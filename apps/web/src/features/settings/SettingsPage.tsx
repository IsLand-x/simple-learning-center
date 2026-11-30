import type { AiProviderConfigView } from "@learning-center/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Copy,
  Globe,
  HardDrive,
  Info,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  queryKeys,
  useAiProvidersQuery,
  useCosStorageConfigQuery,
  useMcpTokensQuery,
  usePreferencesQuery,
  useUpdatePreferencesMutation,
  useWebSearchConfigQuery,
} from "@/hooks/useQueries";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

export function SettingsPage() {
  const qc = useQueryClient();
  const { data: session } = authClient.useSession();

  const providersQuery = useAiProvidersQuery();
  const prefsQuery = usePreferencesQuery();
  const webSearchQuery = useWebSearchConfigQuery();
  const cosQuery = useCosStorageConfigQuery();
  const mcpTokensQuery = useMcpTokensQuery();
  const versionQuery = useQuery({
    queryKey: queryKeys.systemVersion,
    queryFn: () => api.getSystemVersion(),
  });
  const updatePrefsMutation = useUpdatePreferencesMutation();

  // Provider dialog state
  const [providerDialogOpen, setProviderDialogOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<AiProviderConfigView | null>(null);
  const [pName, setPName] = useState("");
  const [pBaseUrl, setPBaseUrl] = useState("");
  const [pApiKey, setPApiKey] = useState("");
  const [pModelsText, setPModelsText] = useState("");
  const [discovering, setDiscovering] = useState(false);
  const [deletingProvider, setDeletingProvider] = useState<AiProviderConfigView | null>(null);

  // Assistant prompt
  const [assistantPrompt, setAssistantPrompt] = useState("");
  useEffect(() => {
    if (prefsQuery.data) {
      setAssistantPrompt(prefsQuery.data.aiPreferences.assistantPrompt);
    }
  }, [prefsQuery.data]);

  // Web search
  const [jinaKey, setJinaKey] = useState("");

  // COS storage
  const [cosEnabled, setCosEnabled] = useState(false);
  const [cosBucket, setCosBucket] = useState("");
  const [cosRegion, setCosRegion] = useState("");
  const [cosSecretId, setCosSecretId] = useState("");
  const [cosSecretKey, setCosSecretKey] = useState("");
  const [cosPrefix, setCosPrefix] = useState("learning-center/images");
  const [cosPublicUrl, setCosPublicUrl] = useState("");

  useEffect(() => {
    if (cosQuery.data) {
      setCosEnabled(cosQuery.data.enabled);
      setCosBucket(cosQuery.data.bucket);
      setCosRegion(cosQuery.data.region);
      setCosSecretId(cosQuery.data.secretId);
      setCosPrefix(cosQuery.data.pathPrefix || "learning-center/images");
      setCosPublicUrl(cosQuery.data.publicBaseUrl);
    }
  }, [cosQuery.data]);

  // MCP token creation
  const [newTokenName, setNewTokenName] = useState("");
  const [createdTokenSecret, setCreatedTokenSecret] = useState<string | null>(null);

  // Account password change
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);

  const saveProviderMutation = useMutation({
    mutationFn: async () => {
      const models = pModelsText
        .split(/[\n,]/)
        .map((m) => m.trim())
        .filter(Boolean);
      const payload = {
        name: pName.trim(),
        baseUrl: pBaseUrl.trim(),
        ...(pApiKey.trim() ? { apiKey: pApiKey.trim() } : {}),
        models,
      };
      if (editingProvider) {
        return api.updateAiProvider(editingProvider.id, payload);
      }
      return api.createAiProvider(payload);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.aiProviders });
      setProviderDialogOpen(false);
      toast.success("模型供应商已保存");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "保存失败"),
  });

  const deleteProviderMutation = useMutation({
    mutationFn: (id: string) => api.deleteAiProvider(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.aiProviders });
      setDeletingProvider(null);
      toast.success("已从服务器数据目录删除该供应商配置");
    },
  });

  const handleDiscoverModels = async () => {
    if (!pBaseUrl.trim()) {
      toast.error("请先填写 API 地址");
      return;
    }
    setDiscovering(true);
    try {
      const res = await api.discoverAiModels({
        providerId: editingProvider?.id,
        baseUrl: pBaseUrl.trim(),
        apiKey: pApiKey.trim(),
      });
      setPBaseUrl(res.baseUrl);
      const existing = pModelsText
        .split(/[\n,]/)
        .map((m) => m.trim())
        .filter(Boolean);
      const merged = [...new Set([...existing, ...res.models.slice(0, 40)])];
      setPModelsText(merged.join("\n"));
      toast.success(`检测到 ${res.models.length} 个模型`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "模型检测失败");
    } finally {
      setDiscovering(false);
    }
  };

  const saveWebSearchMutation = useMutation({
    mutationFn: (apiKey: string) => api.saveWebSearchConfig({ provider: "jina", apiKey }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.webSearch });
      setJinaKey("");
      toast.success("联网搜索配置已加密保存");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "保存失败"),
  });

  const saveCosMutation = useMutation({
    mutationFn: () =>
      api.saveCosStorageConfig({
        enabled: cosEnabled,
        bucket: cosBucket.trim(),
        region: cosRegion.trim(),
        secretId: cosSecretId.trim(),
        ...(cosSecretKey.trim() ? { secretKey: cosSecretKey.trim() } : {}),
        pathPrefix: cosPrefix.trim(),
        publicBaseUrl: cosPublicUrl.trim(),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.cosStorage });
      setCosSecretKey("");
      toast.success("图床存储配置已保存");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "保存失败"),
  });

  const createMcpTokenMutation = useMutation({
    mutationFn: (name: string) => api.createMcpToken(name),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: queryKeys.mcpTokens });
      setNewTokenName("");
      setCreatedTokenSecret(created.secret);
      toast.success("Token 已创建，请妥善复制保存");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "创建失败"),
  });

  const revokeMcpTokenMutation = useMutation({
    mutationFn: (id: string) => api.revokeMcpToken(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.mcpTokens });
      toast.success("已吊销 Token");
    },
  });

  const handleChangePassword = async () => {
    if (!currentPassword || newPassword.length < 8) {
      toast.error("请输入当前密码且新密码至少 8 位");
      return;
    }
    setChangingPassword(true);
    try {
      const res = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: false,
      });
      if (res.error) {
        toast.error(res.error.message || "密码修改失败");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      toast.success("密码已更新");
    } catch {
      toast.error("密码修改失败");
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-background">
      <div className="mx-auto max-w-[880px] px-4 py-5 md:px-7 md:py-6">
        <div className="mb-5">
          <h1 className="text-lg font-semibold tracking-tight">设置</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            所有 API Key 均在服务端 AES-256-GCM 加密存储，不会下发明文到浏览器
          </p>
        </div>

        <Tabs defaultValue="ai">
          <TabsList className="flex-wrap h-auto">
            <TabsTrigger value="ai" className="gap-1.5">
              <Sparkles className="size-3.5" />
              AI 模型
            </TabsTrigger>
            <TabsTrigger value="search" className="gap-1.5">
              <Globe className="size-3.5" />
              联网搜索
            </TabsTrigger>
            <TabsTrigger value="storage" className="gap-1.5">
              <HardDrive className="size-3.5" />
              图床存储
            </TabsTrigger>
            <TabsTrigger value="mcp" className="gap-1.5">
              <KeyRound className="size-3.5" />
              OpenAPI / MCP
            </TabsTrigger>
            <TabsTrigger value="account" className="gap-1.5">
              <Shield className="size-3.5" />
              账号与关于
            </TabsTrigger>
          </TabsList>

          {/* AI Models & Preferences */}
          <TabsContent value="ai" className="space-y-6 pt-2">
            <section className="rounded-lg border border-border bg-card p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">OpenAI 兼容模型供应商</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    由服务端 PiAgent 调用所配置的 `/chat/completions` 端点，支持断网后台继续执行
                  </p>
                </div>
                <Button
                  variant="accent"
                  size="sm"
                  onClick={() => {
                    setEditingProvider(null);
                    setPName("");
                    setPBaseUrl("https://api.openai.com/v1");
                    setPApiKey("");
                    setPModelsText("");
                    setProviderDialogOpen(true);
                  }}
                >
                  <Plus className="size-3.5" />
                  添加供应商
                </Button>
              </div>

              <div className="mt-4 divide-y divide-border rounded-md border border-border">
                {(providersQuery.data ?? []).length === 0 ? (
                  <p className="p-6 text-center text-xs text-muted-foreground">
                    尚未配置 AI 供应商。点击右上角「添加供应商」开始配置。
                  </p>
                ) : (
                  (providersQuery.data ?? []).map((provider) => (
                    <div
                      key={provider.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium">{provider.name}</span>
                          {provider.hasApiKey && (
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                              {provider.apiKeyMasked}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                          {provider.baseUrl}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          模型（{provider.models.length}）：
                          {provider.models.slice(0, 4).join("、") || "未添加"}
                          {provider.models.length > 4 ? " 等" : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            setEditingProvider(provider);
                            setPName(provider.name);
                            setPBaseUrl(provider.baseUrl);
                            setPApiKey("");
                            setPModelsText(provider.models.join("\n"));
                            setProviderDialogOpen(true);
                          }}
                        >
                          编辑
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeletingProvider(provider)}
                        >
                          删除
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-lg border border-border bg-card p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold">AI 助手风格偏好</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  自定义回答风格与语气（仅作为附加偏好，不覆盖系统工具和安全边界）
                </p>
              </div>
              <Textarea
                value={assistantPrompt}
                onChange={(e) => setAssistantPrompt(e.target.value)}
                placeholder="例如：优先用结构化条目回答，结合现实案例解释概念…"
                className="min-h-[96px]"
              />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Switch
                    checked={Boolean(prefsQuery.data?.aiPreferences.autoHideReasoning)}
                    onCheckedChange={(checked) =>
                      updatePrefsMutation.mutate({
                        aiPreferences: { autoHideReasoning: checked },
                      })
                    }
                  />
                  <span className="text-xs text-foreground">回答完成后自动折叠思考过程</span>
                </div>
                <Button
                  variant="accent"
                  size="sm"
                  disabled={updatePrefsMutation.isPending}
                  onClick={() =>
                    updatePrefsMutation.mutate(
                      { aiPreferences: { assistantPrompt } },
                      { onSuccess: () => toast.success("助手偏好已保存") },
                    )
                  }
                >
                  保存偏好
                </Button>
              </div>
            </section>
          </TabsContent>

          {/* Web Search */}
          <TabsContent value="search" className="pt-2">
            <section className="rounded-lg border border-border bg-card p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold">Jina 联网搜索与网页读取</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  启用后，AI 助手在回答需要书外信息的问题时，会将搜索关键词或目标网页 URL 发送至
                  Jina 服务（`s.jina.ai` / `r.jina.ai`）。书籍正文和高亮不会主动发往搜索服务。
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Jina API Key
                  {webSearchQuery.data?.hasApiKey && (
                    <span className="ml-2 font-mono text-foreground">
                      已配置：{webSearchQuery.data.apiKeyMasked}
                    </span>
                  )}
                </label>
                <Input
                  type="password"
                  value={jinaKey}
                  onChange={(e) => setJinaKey(e.target.value)}
                  placeholder={
                    webSearchQuery.data?.hasApiKey
                      ? "输入新 Key 以覆盖，或点击下方清除"
                      : "输入 jina_..."
                  }
                />
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="accent"
                  size="sm"
                  disabled={!jinaKey.trim() || saveWebSearchMutation.isPending}
                  onClick={() => saveWebSearchMutation.mutate(jinaKey.trim())}
                >
                  保存 Key
                </Button>
                {webSearchQuery.data?.hasApiKey && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => saveWebSearchMutation.mutate("")}
                  >
                    清除配置
                  </Button>
                )}
              </div>
            </section>
          </TabsContent>

          {/* COS Storage */}
          <TabsContent value="storage" className="pt-2">
            <section className="rounded-lg border border-border bg-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">腾讯云 COS 图床（可选）</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    用于将 AI 生成的图示同步至外部对象存储，默认保存到服务端本地数据目录
                  </p>
                </div>
                <Switch checked={cosEnabled} onCheckedChange={setCosEnabled} />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">Bucket</label>
                  <Input value={cosBucket} onChange={(e) => setCosBucket(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">Region</label>
                  <Input value={cosRegion} onChange={(e) => setCosRegion(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">SecretId</label>
                  <Input value={cosSecretId} onChange={(e) => setCosSecretId(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">
                    SecretKey {cosQuery.data?.hasSecretKey ? `(${cosQuery.data.secretKeyMasked})` : ""}
                  </label>
                  <Input
                    type="password"
                    value={cosSecretKey}
                    onChange={(e) => setCosSecretKey(e.target.value)}
                    placeholder="留空则保留已保存的密钥"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">路径前缀</label>
                  <Input value={cosPrefix} onChange={(e) => setCosPrefix(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-muted-foreground">公网访问前缀 URL（可选）</label>
                  <Input value={cosPublicUrl} onChange={(e) => setCosPublicUrl(e.target.value)} />
                </div>
              </div>

              <Button
                variant="accent"
                size="sm"
                disabled={saveCosMutation.isPending}
                onClick={() => saveCosMutation.mutate()}
              >
                保存存储配置
              </Button>
            </section>
          </TabsContent>

          {/* MCP & OpenAPI */}
          <TabsContent value="mcp" className="pt-2 space-y-4">
            <section className="rounded-lg border border-border bg-card p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold">OpenAPI 与 MCP Server 接入</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  MCP 端点：<code className="rounded bg-muted px-1.5 py-0.5">{window.location.origin}/api/openapi/mcp</code>
                  {" · "}EPUB 导入：<code className="rounded bg-muted px-1.5 py-0.5">POST /api/openapi/v1/books</code>
                </p>
              </div>

              <div className="flex gap-2">
                <Input
                  value={newTokenName}
                  onChange={(e) => setNewTokenName(e.target.value)}
                  placeholder="输入 Token 备注名称（如 Claude Desktop）"
                  className="max-w-sm"
                />
                <Button
                  variant="accent"
                  size="sm"
                  disabled={!newTokenName.trim() || createMcpTokenMutation.isPending}
                  onClick={() => createMcpTokenMutation.mutate(newTokenName.trim())}
                >
                  生成 Token
                </Button>
              </div>

              {createdTokenSecret && (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/50 p-3">
                  <p className="text-xs font-medium text-foreground">
                    新 Token 仅展示一次，请立即复制保存：
                  </p>
                  <div className="flex items-center gap-2">
                    <Input readOnly value={createdTokenSecret} className="font-mono text-xs" />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard.writeText(createdTokenSecret);
                        toast.success("已复制 Token");
                      }}
                    >
                      <Copy className="size-3.5" />
                      复制
                    </Button>
                  </div>
                </div>
              )}

              <div className="divide-y divide-border rounded-md border border-border">
                {(mcpTokensQuery.data ?? []).length === 0 ? (
                  <p className="p-5 text-center text-xs text-muted-foreground">暂无已创建的 Token</p>
                ) : (
                  (mcpTokensQuery.data ?? []).map((t) => (
                    <div key={t.id} className="flex items-center justify-between gap-2 p-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{t.name}</p>
                        <p className="font-mono text-xs text-muted-foreground">
                          {t.tokenPrefix}
                          {t.lastUsedAt
                            ? ` · 最近使用 ${new Date(t.lastUsedAt).toLocaleString("zh-CN")}`
                            : " · 尚未使用"}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="xs"
                        className="text-destructive hover:text-destructive"
                        onClick={() => revokeMcpTokenMutation.mutate(t.id)}
                      >
                        <Trash2 className="size-3.5" />
                        吊销
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </TabsContent>

          {/* Account & System */}
          <TabsContent value="account" className="pt-2 space-y-4">
            <section className="rounded-lg border border-border bg-card p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold">当前账号</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {session?.user?.name || "Owner"}（{session?.user?.email}）
                </p>
              </div>
              <div className="grid max-w-sm gap-3">
                <Input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="当前密码"
                />
                <Input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="新密码（至少 8 位）"
                />
                <div>
                  <Button
                    variant="accent"
                    size="sm"
                    disabled={changingPassword}
                    onClick={() => void handleChangePassword()}
                  >
                    {changingPassword ? "更新中…" : "修改登录密码"}
                  </Button>
                </div>
              </div>
            </section>

            <section className="rounded-lg border border-border bg-card p-5">
              <div className="flex items-center gap-2">
                <Info className="size-4 text-muted-foreground" />
                <h2 className="text-sm font-semibold">系统版本</h2>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-y-2 text-xs sm:max-w-md">
                <dt className="text-muted-foreground">应用版本</dt>
                <dd className="font-mono">v{versionQuery.data?.version ?? "2.0.0"}</dd>
                <dt className="text-muted-foreground">构建提交</dt>
                <dd className="font-mono truncate">{versionQuery.data?.revision ?? "local"}</dd>
                <dt className="text-muted-foreground">Node 运行时</dt>
                <dd className="font-mono">{versionQuery.data?.nodeVersion ?? "-"}</dd>
              </dl>
            </section>
          </TabsContent>
        </Tabs>
      </div>

      {/* AI Provider Modal */}
      <Dialog open={providerDialogOpen} onOpenChange={setProviderDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogTitle>{editingProvider ? "编辑模型供应商" : "添加模型供应商"}</DialogTitle>
          <DialogDescription>
            支持任何 OpenAI Compatible `/chat/completions` 接口；API Key 仅在服务端加密保存。
          </DialogDescription>
          <div className="flex flex-col gap-3 pt-1">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground">名称</label>
              <Input
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="例如：DeepSeek / OpenAI / Kimi"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground">API Base URL</label>
              <Input
                value={pBaseUrl}
                onChange={(e) => setPBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground">
                API Key
                {editingProvider?.hasApiKey && (
                  <span className="ml-2 font-mono text-foreground">
                    当前：{editingProvider.apiKeyMasked}（留空则不修改）
                  </span>
                )}
              </label>
              <Input
                type="password"
                value={pApiKey}
                onChange={(e) => setPApiKey(e.target.value)}
                placeholder="sk-..."
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-muted-foreground">
                  模型列表（每行一个模型 ID）
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={discovering}
                  onClick={() => void handleDiscoverModels()}
                >
                  {discovering ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <RefreshCw className="size-3" />
                  )}
                  自动检测模型
                </Button>
              </div>
              <Textarea
                value={pModelsText}
                onChange={(e) => setPModelsText(e.target.value)}
                placeholder={"gpt-4o\ndeepseek-chat"}
                className="min-h-[110px] font-mono text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" size="sm" onClick={() => setProviderDialogOpen(false)}>
              取消
            </Button>
            <Button
              variant="accent"
              size="sm"
              disabled={!pName.trim() || !pBaseUrl.trim() || saveProviderMutation.isPending}
              onClick={() => saveProviderMutation.mutate()}
            >
              <Check className="size-3.5" />
              保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deletingProvider)}
        onOpenChange={(o) => !o && setDeletingProvider(null)}
        title={`删除供应商「${deletingProvider?.name}」？`}
        description="仅删除服务器数据目录中的配置数据，不影响第三方账号本身。"
        confirmLabel="删除"
        destructive
        loading={deleteProviderMutation.isPending}
        onConfirm={() => deletingProvider && deleteProviderMutation.mutate(deletingProvider.id)}
      />
    </div>
  );
}
