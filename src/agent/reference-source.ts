// Treat resized Commons photos as one source. Don't infer identity from a
// generic URL path or two user-provided files with the same name.
export function commonsPhoto(source?:string):string|undefined {
  if (!source) return;
  try {
    const {hostname,pathname,searchParams}=new URL(source);
    if ([...searchParams.keys()].some(k=>k!=="width" && k!=="height")) return;
    const title = hostname==="commons.wikimedia.org"
      ? pathname.match(/^\/wiki\/Special:FilePath\/([^/]+)$/i)?.[1]
      : hostname==="upload.wikimedia.org"
        ? pathname.match(/^\/wikipedia\/commons\/(?:thumb\/)?[a-f0-9]\/[a-f0-9]{2}\/([^/]+)(?:\/\d+px-[^/]+)?$/)?.[1]
        : undefined;
    if (!title) return;
    const name=decodeURIComponent(title).normalize("NFC").replaceAll(" ","_");
    if (!name.includes("/") && /\.(?:jpe?g|png|webp)$/i.test(name)) return name;
  } catch { return; }
}
