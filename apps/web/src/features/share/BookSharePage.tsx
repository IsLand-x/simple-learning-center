import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Download, Star } from "lucide-react";
import { useParams } from "react-router-dom";
import { BookCover } from "@/components/BookCover";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";

export function BookSharePage() {
  const { token = "" } = useParams();

  const bookQuery = useQuery({
    queryKey: ["public-share", token],
    queryFn: () => api.getPublicBookShare(token),
    enabled: Boolean(token),
  });

  const doubanQuery = useQuery({
    queryKey: ["public-share", token, "douban"],
    queryFn: () => api.getPublicBookShareDouban(token),
    enabled: Boolean(token) && bookQuery.isSuccess,
  });

  if (bookQuery.isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background p-6">
        <div className="flex w-full max-w-md flex-col items-center gap-4">
          <Skeleton className="h-56 w-36 rounded-md" />
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
        </div>
      </div>
    );
  }

  if (bookQuery.isError || !bookQuery.data) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-background p-6 text-center">
        <h1 className="font-editorial-serif text-xl font-semibold">分享链接不可用</h1>
        <p className="mt-2 text-sm text-muted-foreground">该链接可能已取消或不存在</p>
      </div>
    );
  }

  const { title, author } = bookQuery.data;
  const coverUrl = `/api/public/book-shares/${encodeURIComponent(token)}/cover`;
  const downloadUrl = `/api/public/book-shares/${encodeURIComponent(token)}/epub`;
  const douban = doubanQuery.data;

  return (
    <div className="relative min-h-dvh overflow-y-auto bg-background text-foreground">
      {/* Soft atmospheric cover backdrop */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 overflow-hidden opacity-[0.11] dark:opacity-[0.16]">
        <img
          src={coverUrl}
          alt=""
          className="size-full scale-125 object-cover blur-3xl saturate-150"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = "none";
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-background/60 to-background" />
      </div>

      <main className="relative mx-auto max-w-[720px] pt-[calc(3rem+env(safe-area-inset-top,0px))] pb-[calc(5rem+env(safe-area-inset-bottom,0px))] pl-[max(1.5rem,env(safe-area-inset-left,0px))] pr-[max(1.5rem,env(safe-area-inset-right,0px))] sm:pt-16">
        {/* Literary Hero */}
        <div className="flex flex-col items-center gap-7 text-center sm:flex-row sm:items-start sm:gap-9 sm:text-left">
          <div className="w-40 shrink-0 sm:w-44">
            <BookCover seed={token} title={title} author={author} coverSrc={coverUrl} />
          </div>

          <div className="flex min-w-0 flex-1 flex-col items-center sm:items-start">
            <h1 className="font-editorial-serif text-[26px] leading-snug font-semibold tracking-tight sm:text-[30px]">
              {title}
            </h1>
            <p className="mt-2 text-[14px] text-muted-foreground">{author || "未知作者"}</p>

            {douban?.status === "matched" && douban.rating != null && (
              <div className="mt-3.5 inline-flex items-center gap-1.5 rounded-full bg-editorial-amber-soft px-3 py-1 text-xs font-medium text-foreground">
                <Star className="size-3.5 fill-editorial-amber text-editorial-amber" />
                <span className="tabular-nums">豆瓣 {douban.rating.toFixed(1)}</span>
              </div>
            )}

            <div className="mt-6 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row">
              <Button variant="accent" size="lg" className="w-full rounded-full sm:w-auto" asChild>
                <a href={downloadUrl} download={`${title}.epub`}>
                  <Download className="size-4" />
                  下载 EPUB 原文件
                </a>
              </Button>
              {douban?.status === "matched" && (
                <Button variant="outline" size="lg" className="w-full rounded-full sm:w-auto" asChild>
                  <a href={douban.url} target="_blank" rel="noopener noreferrer">
                    豆瓣条目
                    <ArrowUpRight className="size-4" />
                  </a>
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Editorial Synopsis & Reviews (unboxed hairline layout) */}
        {douban?.status === "matched" && (douban.description || douban.reviews.length > 0) && (
          <div className="mt-12 space-y-8 border-t border-border/65 pt-8">
            {douban.description && (
              <section>
                <h2 className="text-xs font-medium tracking-wider text-muted-foreground">内容简介</h2>
                <p className="mt-3 text-[15px] leading-[1.82] whitespace-pre-line text-foreground/90">
                  {douban.description}
                </p>
              </section>
            )}

            {douban.reviews.length > 0 && (
              <section className="border-t border-border/55 pt-7">
                <h2 className="text-xs font-medium tracking-wider text-muted-foreground">精选书评</h2>
                <ul className="mt-3 divide-y divide-border/50">
                  {douban.reviews.map((r) => (
                    <li key={r.url} className="py-3">
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group flex items-baseline justify-between gap-3 text-[14.5px] font-medium text-foreground transition-opacity hover:opacity-75"
                      >
                        <span className="leading-snug">{r.title}</span>
                        <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </a>
                      {r.author && (
                        <p className="mt-0.5 text-xs text-muted-foreground">{r.author}</p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        <footer className="mt-16 border-t border-border/50 pt-5 text-center text-[11.5px] text-muted-foreground/75">
          由个人书房分享 · 仅含公开书目信息与 EPUB 原文件
        </footer>
      </main>
    </div>
  );
}
