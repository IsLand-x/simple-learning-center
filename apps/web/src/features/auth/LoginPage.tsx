import { BookOpen, Eye, EyeOff, Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";

export function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;

    setSubmitting(true);
    try {
      const result = await authClient.signIn.email({
        email: email.trim(),
        password,
      });

      if (result.error) {
        toast.error(result.error.message || "邮箱或密码错误");
        return;
      }

      navigate("/", { replace: true });
    } catch {
      toast.error("无法连接到服务器，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="safe-pt safe-pb flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex h-16 shrink-0 items-center px-6 sm:px-10">
        <div className="flex items-center gap-2 text-foreground">
          <BookOpen className="size-5 stroke-[1.8]" />
          <span className="text-[16px] leading-none font-semibold tracking-tight">读书</span>
        </div>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-6 pb-20">
        <div className="w-full max-w-[340px]">
          <div className="mb-7 flex flex-col items-start">
            <div className="mb-4 flex size-11 items-center justify-center rounded-xl border border-border/80 bg-muted/60">
              <BookOpen className="size-5 text-foreground" />
            </div>
            <h1 className="text-[24px] leading-tight font-semibold tracking-tight text-foreground">
              登录学习中心
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              私密自托管阅读工作台，仅限管理员账号登录
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="email" className="text-xs font-medium text-muted-foreground">
                邮箱
              </label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                autoFocus
                required
                placeholder="输入你的邮箱地址"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-10 rounded-lg border-border/80 bg-transparent px-3"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="password" className="text-xs font-medium text-muted-foreground">
                密码
              </label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  placeholder="输入登录密码"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-10 rounded-lg border-border/80 bg-transparent pr-10 pl-3"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  title={showPassword ? "隐藏密码" : "显示密码"}
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded p-1 text-muted-foreground outline-none transition-colors hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              variant="accent"
              disabled={submitting}
              className="mt-2 h-10 w-full rounded-lg"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  登录中…
                </>
              ) : (
                "继续"
              )}
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}
