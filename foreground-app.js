// Query only the foreground process, only on an Alt + edge gesture.
function createReader() {
  const koffi = require('koffi');
  const user = koffi.load('user32.dll');
  const kernel = koffi.load('kernel32.dll');
  const foreground = user.func('void * __stdcall GetForegroundWindow()');
  const getPid = user.func('uint32_t __stdcall GetWindowThreadProcessId(void *window, void *pid)');
  const open = kernel.func('void * __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)');
  const query = kernel.func('int __stdcall QueryFullProcessImageNameW(void *handle, uint32_t flags, void *name, void *size)');
  const close = kernel.func('int __stdcall CloseHandle(void *handle)');
  const name = Buffer.alloc(32768 * 2);
  const size = Buffer.alloc(4);
  const pid = Buffer.alloc(4);
  return () => {
    const window = foreground();
    if (!window || !getPid(window, pid)) return '';
    const handle = open(0x1000, 0, pid.readUInt32LE()); // PROCESS_QUERY_LIMITED_INFORMATION
    if (!handle) return '';
    try {
      size.writeUInt32LE(name.length / 2);
      if (!query(handle, 0, name, size)) return '';
      return name.toString('utf16le', 0, size.readUInt32LE() * 2);
    } finally {
      close(handle);
    }
  };
}

let reader;
exports.current = () => {
  reader ||= createReader();
  return reader();
};
