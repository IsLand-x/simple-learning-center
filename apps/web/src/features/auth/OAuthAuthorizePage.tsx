import type { OAuthConsentInfo } from "@learning-center/shared";
import { AlertCircle, CheckCircle2, Globe, Loader2, ShieldCheck, User } from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

export function OAuthAuthorizePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { data: session, isPending } = authClient.useSession();

  const [info, setInfo] = useState<OAuthConsentInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<"approve" | "deny" | null>(null);

  useEffect(() => {
    if (isPending || !session?.user) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    api
      .getOAuthConsentInfo(location.search)
      .then((data) => {
        if (!cancelled) {
          setInfo(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "无效的授权请求");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isPending, session?.user, location.search]);

  if (isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  }

  if (!session?.user) {
    const nextPath = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(nextPath)}`} replace />;
  }

  const handleDecision = async (decision: "approve" | "deny") => {
    const params = new URLSearchParams(location.search);
    setSubmitting(decision);
    try {
      const res = await api.submitOAuthConsent({
        decision,
        client_id: params.get("client_id") ?? "",
        redirect_uri: params.get("redirect_uri") ?? "",
        response_type: params.get("response_type") ?? "",
        code_challenge: params.get("code_challenge") ?? "",
        code_challenge_method: params.get("code_challenge_method") ?? "",
        state: params.get("state") ?? undefined,
        scope: params.get("scope") ?? undefined,
        resource: params.get("resource") ?? undefined,
      });
      window.location.assign(res.redirectTo);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "提交授权失败");
      setSubmitting(null);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-10 text-foreground">
      <div className="w-full max-w-[420px]">
        <div className="mb-7 space-y-1.5">
          <div className="mb-4 h-[2px] w-7 rounded-full bg-editorial-amber" />
          <h1 className="font-editorial-serif text-[24px] leading-tight font-semibold tracking-tight text-foreground">
            授权 MCP 客户端访问
          </h1>
          <p className="text-[13px] text-muted-foreground">
            请确认该外部应用是否可信，授权后可随时在「设置 → OpenAPI / MCP」中撤销
          </p>
        </div>

        {loading ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-card/60 px-5 py-8 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            <span>正在校验授权请求…</span>
          </div>
        ) : error || !info ? (
          <div className="space-y-4 rounded-xl border border-destructive/30 bg-card/60 p-5">
            <div className="flex items-start gap-2.5 text-sm text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{error || "授权参数无效"}</span>
            </div>
            <Button variant="outline" size="sm" onClick={() => navigate("/", { replace: true })}>
              返回书架
            </Button>
          </div>
        ) : (
          <div className="space-y-5 rounded-xl border border-border/70 bg-card/60 p-5">
            <div className="space-y-3 border-b border-border/60 pb-4">
              <div>
                <p className="text-xs text-muted-foreground">请求授权的应用</p>
                <p className="mt-0.5 text-[16px] font-semibold text-foreground">
                  {info.clientName}
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Globe className="size-3.5 shrink-0" />
                <span className="truncate font-mono" title={info.redirectUri}>
                  回调地址：{info.redirectHost}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <User className="size-3.5 shrink-0" />
                <span className="truncate">
                  当前账号：{info.user.name}（{info.user.email}）
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <ShieldCheck className="size-3.5 text-editorial-amber" />
                <span>请求权限范围（{info.scope}）</span>
              </div>
              <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/80" />
                  <span>读取你的书架书籍、阅读进度、高亮与评论笔记</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/80" />
                  <span>查看与管理书单，将书籍移入回收站或导入新的 EPUB 书籍</span>
                </li>
              </ul>
            </div>

            <div className="flex items-center gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={submitting !== null}
                onClick={() => void handleDecision("deny")}
                className="flex-1 rounded-lg"
              >
                {submitting === "deny" ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    正在拒绝…
                  </>
                ) : (
                  "拒绝"
                )}
              </Button>
              <Button
                type="button"
                variant="accent"
                size="lg"
                disabled={submitting !== null}
                onClick={() => void handleDecision("approve")}
                className="flex-1 rounded-lg"
              >
                {submitting === "approve" ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    正在授权…
                  </>
                ) : (
                  "允许访问"
                )}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
