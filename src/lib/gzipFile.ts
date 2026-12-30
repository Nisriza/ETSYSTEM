/** Compresses a file before upload, because Vercel accepts at most 4.5 MB. */
export function gzipFile(file: File): Promise<Blob> {
  return new Response(file.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}
