// Only clocks, entropy and diagnostic output are available to the guest.
// No directories, network sockets or environment variables are inherited.
const decoder = new TextDecoder()

export function imports(memory: () => WebAssembly.Memory) {
  const data = () => new DataView(memory().buffer)
  const bytes = (ptr: number, size: number) => new Uint8Array(memory().buffer, ptr, size)
  const badFile = () => 8 // WASI ERRNO_BADF
  const wasi = {
    random_get(ptr: number, len: number) {
      for (let offset = 0; offset < len; offset += 65536) {
        const part = bytes(ptr + offset, Math.min(65536, len - offset))
        part.set(crypto.getRandomValues(new Uint8Array(part.length)))
      }
      return 0
    },
    clock_time_get(id: number, _precision: bigint, ptr: number) {
      if (id !== 0 && id !== 1) return 28
      const ns = id === 0 ? BigInt(Date.now()) * 1000000n : BigInt(Math.floor(performance.now() * 1e6))
      data().setBigUint64(ptr, ns, true)
      return 0
    },
    environ_sizes_get(count: number, size: number) {
      data().setUint32(count, 0, true)
      data().setUint32(size, 0, true)
      return 0
    },
    environ_get: () => 0,
    fd_write(fd: number, ptr: number, count: number, written: number) {
      if (fd !== 1 && fd !== 2) return badFile()
      let total = 0
      let text = ''
      for (let i = 0; i < count; i++, ptr += 8) {
        const buffer = bytes(data().getUint32(ptr, true), data().getUint32(ptr + 4, true))
        total += buffer.length
        text += decoder.decode(buffer.slice())
      }
      console.debug(text)
      data().setUint32(written, total, true)
      return 0
    },
    fd_close: badFile, fd_fdstat_get: badFile, fd_filestat_get: badFile,
    fd_prestat_get: badFile, fd_prestat_dir_name: badFile, fd_read: badFile,
    fd_seek: badFile, fd_sync: badFile, path_create_directory: badFile,
    path_filestat_get: badFile, path_open: badFile, path_rename: badFile,
    poll_oneoff: () => 52, sched_yield: () => 0,
    proc_exit(code: number) { throw new Error('Glowberry exited with code ' + code) },
  }
  return wasi
}
