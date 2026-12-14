(() => {
  const dialog = document.getElementById('tutorial-dialog');
  const panel = document.getElementById('tutorial-panel');
  const finish = document.getElementById('tutorial-finish');
  const skip = document.getElementById('tutorial-skip');
  const error = document.getElementById('tutorial-error');
  let updateReceived = false;

  function render(state) {
    document.querySelectorAll('[data-tutorial-modifier]').forEach((label) => {
      label.textContent = state.modifier;
    });
    if (dialog) {
      if (state.step === 'open' && !dialog.open) dialog.showModal();
      else if (state.step !== 'open' && dialog.open) dialog.close();
    }
    if (panel) panel.hidden = state.step !== 'write';
  }

  async function complete() {
    const button = finish || skip;
    button.disabled = true;
    error.hidden = true;
    try {
      render(await window.electronAPI.completeTutorial());
      if (finish) document.getElementById('input').focus();
    } catch {
      error.textContent = '完了できませんでした。もう一度お試しください。';
      error.hidden = false;
    } finally {
      button.disabled = false;
    }
  }

  skip?.addEventListener('click', complete);
  finish?.addEventListener('click', complete);
  dialog?.addEventListener('cancel', (event) => {
    event.preventDefault();
    complete();
  });
  window.electronAPI.onTutorialUpdated((state) => {
    updateReceived = true;
    render(state);
  });
  window.electronAPI.getTutorialState().then((state) => {
    if (!updateReceived) render(state);
  });
})();
