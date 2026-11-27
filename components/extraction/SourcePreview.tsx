"use client";
import { FileSpreadsheet } from "lucide-react";
import { useEffect, useState } from "react";
import { loadBlob } from "@/lib/client/store";
import { Card, Skeleton } from "../ui";

function ImagePreview({ url, name }: { url: string; name: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={name} className="w-full" />;
}

export function SourcePreview({ fileId, mime, name }: { fileId: string; mime: string; name: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let u: string | null = null;
    let live = true;
    void loadBlob(fileId).then((b) => { if (!live) return; if (!b) { setMissing(true); return; } u = URL.createObjectURL(b); setUrl(u); });
    return () => { live = false; if (u) URL.revokeObjectURL(u); };
  }, [fileId]);
  const isImg = mime.startsWith("image/");
  const isPdf = mime === "application/pdf";
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-600"><span className="truncate">Original: {name}</span>{url && <a href={url} target="_blank" rel="noreferrer" className="ml-2 shrink-0 text-indigo-600">Open full size</a>}</div>
      <div className="max-h-[70vh] overflow-auto bg-slate-100 scroll-thin">
        {missing ? <p className="p-8 text-center text-sm text-slate-500">The original file is no longer stored in this browser.</p>
          : !url ? <Skeleton className="m-4 h-96" />
          : isImg ? <ImagePreview url={url} name={name} />
          : isPdf ? <iframe src={url} title={name} className="h-[70vh] w-full" />
          : <div className="flex flex-col items-center p-10 text-center text-sm text-slate-500"><FileSpreadsheet className="mb-2 h-8 w-8" />Spreadsheet preview is not shown. The rows on the right were read directly from the file.</div>}
      </div>
    </Card>
  );
}
