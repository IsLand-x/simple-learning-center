import { useQuery } from "@tanstack/react-query";
import { BookOpen, Download, ExternalLink, Star } from "lucide-react";
import { useParams } from "react-router-dom";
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
        <div className="flex w-full max-w-md flex-col gap-3">
          <Skeleton className="h-44 w-32 rounded-md" />
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
        </div>
      </div>
    );
  }

  if (bookQuery.isError || !bookQuery.data) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-background p-6 text-center">
        <BookOpen className="mb-3 size-10 text-muted-foreground/50" />
        <h1 className="text-lg font-semibold">分享链接不可用</h1>
        <p className="mt-1 text-sm text-muted-foreground">该链接可能已取消或不存在</p>
      </div>
    );
  }

  const { title, author } = bookQuery.data;
  const coverUrl = `/api/public/book-shares/${encodeURIComponent(token)}/cover`;
  const downloadUrl = `/api/public/book-shares/${encodeURIComponent(token)}/epub`;
  const douban = doubanQuery.data;

  return (
    <div className="min-h-dvh overflow-y-auto bg-background px-6 py-12 text-foreground">
      <div className="mx-auto max-w-2xl">
        <div className="flex flex-col gap-6 rounded-xl border border-border bg-card p-6 sm:flex-row">
          <div className="book-cover-spine relative h-52 w-36 shrink-0 overflow-hidden border border-border bg-muted">
            <img
              src={coverUrl}
              alt={title}
              className="size-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = "none";
              }}
            />
          </div>

          <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
            <div>
              <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
              <p className="mt-1 text-sm text-muted-foreground">{author || "未知作者"}</p>
              {douban?.status === "matched" && douban.rating != null && (
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
                  <Star className="size-3.5 fill-amber-400 text-amber-400" />
                  <span>豆瓣评分 {douban.rating.toFixed(1)}</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="accent" asChild>
                <a href={downloadUrl} download={`${title}.epub`}>
                  <Download className="size-4" />
                  下载 EPUB
                </a>
              </Button>
              {douban?.status === "matched" && (
                <Button variant="outline" asChild>
                  <a href={douban.url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-4" />
                    查看豆瓣条目
                  </a>
                </Button>
              )}
            </div>
          </div>
        </div>

        {douban?.status === "matched" && (douban.description || douban.reviews.length > 0) && (
          <div className="mt-6 flex flex-col gap-4 rounded-xl border border-border bg-card p-6">
            {douban.description && (
              <div>
                <h2 className="text-sm font-semibold">内容简介</h2>
                <p className="mt-2 text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
                  {douban.description}
                </p>
              </div>
            )}
            {douban.reviews.length > 0 && (
              <div>
                <h2 className="text-sm font-semibold">精选书评</h2>
                <ul className="mt-2 flex flex-col gap-2">
                  {douban.reviews.map((r) => (
                    <li key={r.url} className="text-sm">
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#2383e2] hover:underline dark:text-blue-400"
                      >
                        {r.title}
                      </a>
                      {r.author && (
                        <span className="ml-2 text-xs text-muted-foreground">by {r.author}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
