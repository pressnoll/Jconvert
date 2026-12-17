// A failed native conversion may already have written a partial file. Reset the
// destination before retrying, and never retry output/storage or size failures.
export async function convertAutomatically(file, options, context, engines) {
  if (!options.compatibility) {
    try { return await engines.native(file, options, context); }
    catch (error) {
      if (error.code === 'OUTPUT_WRITE_FAILED' || error.name === 'AbortError' ||
          /limit|exceed|disk|storage|memory|allocation|too large/i.test(error.message || '')) throw error;
      context.progress('Trying additional audio and video support', null);
      await context.reset();
    }
  }
  const blob = await engines.fallback(file, options, context.progress);
  return { blob, mime: blob.type, note: 'Converted on your device. This conversion supports outputs up to 256 MiB.' };
}
