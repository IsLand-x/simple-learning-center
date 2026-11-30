import "katex/dist/katex.min.css";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { cn } from "@/lib/utils";

export function MarkdownContent({
  content,
  className,
  onImageClick,
}: {
  content: string;
  className?: string;
  onImageClick?: (src: string, alt?: string) => void;
}) {
  return (
    <div className={cn("reader-markdown break-words", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          a: ({ href, children }) => {
            const safe = href && /^https?:\/\//i.test(href) ? href : undefined;
            if (!safe) return <span>{children}</span>;
            return (
              <a href={safe} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
          img: ({ src, alt }) => {
            if (!src) return null;
            return (
              <img
                src={src}
                alt={alt || ""}
                loading="lazy"
                onClick={onImageClick ? () => onImageClick(src, alt) : undefined}
                className={cn(onImageClick && "cursor-zoom-in")}
              />
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
