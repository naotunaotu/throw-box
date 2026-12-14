// Prefix sums let the reader find a note by scroll position without walking
// through every note on each frame. Heights include the gap after each card.
class ReadHeightIndex {
  constructor(heights) {
    this.heights = heights;
    this.tree = new Float64Array(heights.length + 1);
    for (let i = 1; i < this.tree.length; i++) {
      this.tree[i] += heights[i - 1];
      const parent = i + (i & -i);
      if (parent < this.tree.length) this.tree[parent] += this.tree[i];
    }
  }

  offset(index) {
    let sum = 0;
    for (let i = index; i > 0; i -= i & -i) sum += this.tree[i];
    return sum;
  }

  update(index, height) {
    const delta = height - this.heights[index];
    this.heights[index] = height;
    for (let i = index + 1; i < this.tree.length; i += i & -i) this.tree[i] += delta;
  }

  at(offset) {
    let index = 0;
    let sum = 0;
    let bit = 1;
    while (bit * 2 < this.tree.length) bit *= 2;
    for (; bit > 0; bit >>= 1) {
      const next = index + bit;
      if (next < this.tree.length && sum + this.tree[next] <= offset) {
        sum += this.tree[next];
        index = next;
      }
    }
    return Math.min(index, Math.max(0, this.heights.length - 1));
  }
}

class VirtualReadView {
  constructor(root, createCard) {
    this.root = root;
    this.createCard = createCard;
    this.items = [];
    this.positions = new Map();
    this.measured = new Map();
    this.mounted = new Map();
    this.index = new ReadHeightIndex([]);
    this.active = false;
    this.frame = 0;
    this.width = 0;
    this.gap = 16;
    this.paddingTop = 24;
    this.paddingBottom = 24;
    this.content = document.createElement('div');
    this.content.className = 'read-virtual-content';
    root.replaceChildren(this.content);
    this.cardObserver = new ResizeObserver((entries) => {
      if (!this.active) return;
      this.recordHeights(entries.map(({ target }) => target));
    });
    this.viewportObserver = new ResizeObserver(() => {
      if (!this.active || !root.clientWidth) return;
      if (root.clientWidth !== this.width) this.setItems(this.items);
      this.schedule();
    });
    this.viewportObserver.observe(root);
    root.addEventListener('scroll', () => this.schedule(), { passive: true });
  }

  sameContent(a, b) {
    return a.text === b.text && a.updatedAt === b.updatedAt &&
      a.createdAt === b.createdAt && (a.tags || []).join('\0') === (b.tags || []).join('\0');
  }

  estimate(note) {
    // Estimate from the source without parsing offscreen HTML or loading images.
    const html = note.text || '';
    const lines = (html.match(/<br\b|<\/(?:div|p|li|h[1-6])>/gi) || []).length;
    const images = (html.match(/<img\b/gi) || []).length;
    const characters = html.replace(/<[^>]*>/g, '').length;
    const columns = Math.max(12, Math.floor((this.width - 82) / 12));
    return 70 + Math.max(1, lines, Math.ceil(characters / columns)) * 27.2 + images * 200 + this.gap;
  }

  anchor() {
    if (!this.items.length) return null;
    const index = this.index.at(Math.max(0, this.root.scrollTop - this.paddingTop));
    return {
      id: this.items[index].id,
      offset: this.root.scrollTop - this.paddingTop - this.index.offset(index),
      atTop: this.root.scrollTop === 0,
      atBottom: this.root.scrollTop + this.root.clientHeight >=
        this.paddingTop + this.index.offset(this.items.length) - this.gap + this.paddingBottom - 1
    };
  }

  restoreAnchor(anchor) {
    if (!anchor || anchor.atTop) {
      this.root.scrollTop = 0;
    } else if (anchor.atBottom) {
      this.root.scrollTop = this.root.scrollHeight;
    } else if (this.positions.has(anchor.id)) {
      const index = this.positions.get(anchor.id);
      // An edited or reflowed note can be shorter than the old reading offset.
      const offset = Math.min(anchor.offset, Math.max(0, this.index.heights[index] - this.gap - 1));
      this.root.scrollTop = this.paddingTop + this.index.offset(index) + offset;
    }
  }

  setItems(items, { resetScroll = false } = {}) {
    const anchor = resetScroll ? null : this.anchor();
    this.width = this.root.clientWidth;
    const style = getComputedStyle(this.root);
    this.paddingTop = parseFloat(style.paddingTop) || 0;
    this.paddingBottom = parseFloat(style.paddingBottom) || 0;
    const previous = new Map(this.items.map((note) => [note.id, note]));
    this.items = items;
    this.positions = new Map(items.map((note, index) => [note.id, index]));
    for (const [id, card] of this.mounted) {
      const next = items[this.positions.get(id)];
      if (!next || !this.sameContent(previous.get(id), next)) this.removeCard(id, card);
    }
    for (const [id, cached] of this.measured) {
      const note = items[this.positions.get(id)];
      if (!note || cached.width !== this.width || !this.sameContent(cached.note, note)) {
        this.measured.delete(id);
      }
    }
    this.index = new ReadHeightIndex(items.map((note) =>
      this.measured.get(note.id)?.height ?? this.estimate(note)
    ));
    this.updateGeometry();
    this.restoreAnchor(anchor);
    this.schedule();
  }

  setActive(active) {
    this.active = active;
    if (active) {
      for (const card of this.mounted.values()) this.cardObserver.observe(card);
      this.schedule();
    } else {
      this.cardObserver.disconnect();
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  schedule() {
    if (!this.active || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  removeCard(id, card) {
    this.cardObserver.unobserve(card);
    card.remove();
    this.mounted.delete(id);
  }

  updateGeometry() {
    this.content.style.height = `${Math.max(0, this.index.offset(this.items.length) - this.gap)}px`;
    for (const [id, card] of this.mounted) {
      const index = this.positions.get(id);
      card.style.top = `${this.index.offset(index)}px`;
    }
  }

  recordHeights(cards) {
    const anchor = this.anchor();
    let changed = false;
    for (const card of cards) {
      const id = card.dataset.noteId;
      if (this.mounted.get(id) !== card) continue;
      const index = this.positions.get(id);
      const height = card.getBoundingClientRect().height + this.gap;
      this.measured.set(id, { height, width: this.width, note: this.items[index] });
      if (Math.abs(this.index.heights[index] - height) > 0.5) {
        this.index.update(index, height);
        changed = true;
      }
    }
    if (changed) {
      this.updateGeometry();
      this.restoreAnchor(anchor);
      this.schedule();
    }
  }

  render() {
    if (!this.root.clientHeight) return;
    const top = Math.max(0, this.root.scrollTop - this.paddingTop);
    const overscan = this.root.clientHeight;
    const start = this.index.at(Math.max(0, top - overscan));
    const end = Math.min(this.items.length, this.index.at(top + this.root.clientHeight + overscan) + 1);
    for (const [id, card] of this.mounted) {
      const index = this.positions.get(id);
      if (index < start || index >= end) this.removeCard(id, card);
    }
    // Keep DOM order consistent with reading order, including when scrolling up.
    let cursor = this.content.firstElementChild;
    for (let i = start; i < end; i++) {
      const note = this.items[i];
      let card = this.mounted.get(note.id);
      if (!card) {
        card = this.createCard(note);
        card.dataset.noteId = note.id;
        card.classList.add('read-note-virtual');
        this.mounted.set(note.id, card);
        this.cardObserver.observe(card);
      }
      card.style.top = `${this.index.offset(i)}px`;
      if (card !== cursor) this.content.insertBefore(card, cursor);
      cursor = card.nextElementSibling;
    }
    // Measure only the small mounted window; image loads are handled by the observer.
    this.recordHeights([...this.mounted.values()]);
  }
}

window.VirtualReadView = VirtualReadView;
