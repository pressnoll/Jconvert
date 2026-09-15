// Wrap one Emscripten output node, without modifying other files' operations.
export function boundFileWrites(fs, path, limit) {
  const node = fs.lookupPath(path).node;
  const originalWrite = node.stream_ops.write;
  let exceeded = false;
  node.stream_ops = { ...node.stream_ops, write(stream, buffer, offset, length, position, canOwn) {
    if (!Number.isSafeInteger(position) || position < 0 || position + length > limit) {
      exceeded = true;
      throw new fs.ErrnoError(51); // ENOSPC
    }
    return originalWrite(stream, buffer, offset, length, position, canOwn);
  } };
  return () => exceeded;
}
