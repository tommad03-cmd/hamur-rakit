import React, { useState, useEffect, useRef } from "react";
import {
  Sparkles,
  Lock,
  Unlock,
  Plus,
  Settings,
  Download,
  Trash2,
  Image as ImageIcon,
  Send,
  Search,
  X,
  Users,
  MessageSquare,
  Check,
  Layers,
  AlertCircle
} from "lucide-react";
import {
  WONDEL_SKILLS,
  TEAM_PRESETS,
  skillToAgentConfig
} from "./data/wondelSkills";
import {
  type AgentConfig,
  type ChatAttachment,
  runAgentTurn
} from "./services/geminiService";
import { ApiKeyModal } from "./components/ApiKeyModal";

interface ChatMessage {
  id: string;
  senderType: "user" | "agent" | "system";
  agentId?: string;
  agentName?: string;
  agentHandle?: string;
  agentColor?: string;
  text: string;
  imageUrl?: string;
  timestamp: string;
  isError?: boolean;
}

interface ChatSession {
  id: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
  activeAgentIds: string[];
  stats: {
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
    costIdr: number;
  };
}

const STORAGE_KEY_API = "hamurrakit_gemini_api_key";
const STORAGE_KEY_MODEL = "hamurrakit_gemini_model";
const STORAGE_KEY_SESSIONS = "hamurrakit_sessions_v1";
const STORAGE_KEY_CUSTOM_PROMPTS = "hamurrakit_custom_prompts_v1";

function createInitialSession(preset = TEAM_PRESETS[0]): ChatSession {
  const firstAgent = WONDEL_SKILLS.find((s) => s.id === preset.agentIds[0]) || WONDEL_SKILLS[0];
  return {
    id: `session-${Date.now()}`,
    title: preset.title,
    updatedAt: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
    activeAgentIds: [...preset.agentIds],
    messages: [
      {
        id: `msg-welcome-${Date.now()}`,
        senderType: "agent",
        agentId: firstAgent.id,
        agentName: firstAgent.handle,
        agentHandle: firstAgent.handle,
        agentColor: firstAgent.color,
        text: preset.welcomeMessage,
        timestamp: "Siap"
      }
    ],
    stats: {
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      costIdr: 0
    }
  };
}

export function App() {
  // Pengaturan API Key & Model
  const [apiKey, setApiKey] = useState<string>(() => localStorage.getItem(STORAGE_KEY_API) || "");
  const [selectedModel, setSelectedModel] = useState<string>(
  () => localStorage.getItem(STORAGE_KEY_MODEL) || "gemini-3.5-flash-lite"
  );
  const [isApiModalOpen, setIsApiModalOpen] = useState<boolean>(false);

  // Kustomisasi System Prompt per Agen
  const [customPrompts, setCustomPrompts] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY_CUSTOM_PROMPTS) || "{}");
    } catch {
      return {};
    }
  });

  // Sesi Chat & Riwayat
  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SESSIONS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // abaikan error parse
    }
    return [createInitialSession()];
  });

  const [currentSessionId, setCurrentSessionId] = useState<string>(() => sessions[0]?.id || "");
  const [sidebarTab, setSidebarTab] = useState<"history" | "team">("team");
  const [isTeamLocked] = useState<boolean>(false);

  // Input & Lampiran Gambar (Ctrl+V / Upload)
  const [inputText, setInputText] = useState<string>("");
  const [attachment, setAttachment] = useState<ChatAttachment | null>(null);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [activeTypingAgent, setActiveTypingAgent] = useState<string | null>(null);

  // Modals
  const [isAddAgentModalOpen, setIsAddAgentModalOpen] = useState<boolean>(false);
  const [skillSearch, setSkillSearch] = useState<string>("");
  const [skillCategoryFilter, setSkillCategoryFilter] = useState<string>("Semua");
  const [editingAgent, setEditingAgent] = useState<AgentConfig | null>(null);
  const [editingPromptText, setEditingPromptText] = useState<string>("");
  const [isPresetMenuOpen, setIsPresetMenuOpen] = useState<boolean>(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const currentSession =
    sessions.find((s) => s.id === currentSessionId) || sessions[0];

  const activeAgents: AgentConfig[] = currentSession.activeAgentIds
    .map((id) => WONDEL_SKILLS.find((s) => s.id === id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .map((s) => ({
      ...skillToAgentConfig(s),
      systemPrompt: customPrompts[s.id] ?? s.systemPrompt
    }));

  // Simpan ke localStorage otomatis
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_SESSIONS, JSON.stringify(sessions));
    } catch {
      // Jika penuh karena gambar besar, simpan versi tanpa base64 lama
    }
  }, [sessions]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_CUSTOM_PROMPTS, JSON.stringify(customPrompts));
  }, [customPrompts]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [currentSession.messages.length, activeTypingAgent]);

  const handleSaveApiKey = (newKey: string) => {
    setApiKey(newKey);
    localStorage.setItem(STORAGE_KEY_API, newKey);
  };

  const handleChangeModel = (model: string) => {
    setSelectedModel(model);
    localStorage.setItem(STORAGE_KEY_MODEL, model);
  };

  const updateCurrentSession = (updater: (prev: ChatSession) => ChatSession) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === currentSession.id ? updater(s) : s))
    );
  };

  // Handler Paste Gambar (Ctrl+V)
  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith("image/")) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          readImageFile(file);
          break;
        }
      }
    }
  };

  const readImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64Data = result.split(",")[1];
      setAttachment({
        mimeType: file.type || "image/png",
        data: base64Data,
        previewUrl: result
      });
    };
    reader.readAsDataURL(file);
  };

  // Deteksi @mention untuk menentukan agen mana saja yang merespons
  const resolveTargetAgents = (prompt: string): AgentConfig[] => {
    const lower = prompt.toLowerCase();
    if (lower.includes("@all")) {
      return activeAgents;
    }
    const mentioned = activeAgents.filter((a) =>
      lower.includes(`@${a.handle.toLowerCase()}`)
    );
    if (mentioned.length > 0) {
      return mentioned;
    }
    // Default: agen pertama (koordinator sesi)
    return activeAgents.slice(0, 1);
  };

  const handleSendMessage = async () => {
    const trimmed = inputText.trim();
    if ((!trimmed && !attachment) || isGenerating) return;

    if (!apiKey) {
      setIsApiModalOpen(true);
      return;
    }

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      senderType: "user",
      text: trimmed || "(Mengirim lampiran gambar untuk dianalisis)",
      imageUrl: attachment?.previewUrl,
      timestamp: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
    };

    const currentAttachment = attachment;
    setInputText("");
    setAttachment(null);

    // Perbarui judul sesi otomatis jika masih default & ini pesan user pertama
    const isFirstUserMsg = !currentSession.messages.some((m) => m.senderType === "user");
    const autoTitle =
      isFirstUserMsg && trimmed
        ? trimmed.replace(/@\w+/g, "").trim().slice(0, 38) || currentSession.title
        : currentSession.title;

    updateCurrentSession((prev) => ({
      ...prev,
      title: autoTitle,
      updatedAt: userMsg.timestamp,
      messages: [...prev.messages, userMsg]
    }));

    const targets = resolveTargetAgents(trimmed);
    setIsGenerating(true);

    // Susun ringkasan konteks percakapan terakhir (maks 6 pesan terakhir)
    let runningContext = currentSession.messages
      .slice(-6)
      .map((m) =>
        m.senderType === "user"
          ? `User: ${m.text}`
          : `@${m.agentHandle}: ${m.text}`
      )
      .join("\n\n");

    for (const agent of targets) {
      setActiveTypingAgent(agent.handle);
      try {
        const result = await runAgentTurn({
          apiKey,
          model: selectedModel,
          agent,
          userMessage: userMsg.text,
          conversationContext: runningContext,
          image: currentAttachment
        });

        const agentMsg: ChatMessage = {
          id: `agent-${agent.id}-${Date.now()}`,
          senderType: "agent",
          agentId: agent.id,
          agentName: agent.handle,
          agentHandle: agent.handle,
          agentColor: agent.color,
          text: result.text,
          timestamp: new Date().toLocaleTimeString("id-ID", {
            hour: "2-digit",
            minute: "2-digit"
          })
        };

        runningContext += `\n\n@${agent.handle}: ${result.text}`;

        updateCurrentSession((prev) => ({
          ...prev,
          messages: [...prev.messages, agentMsg],
          stats: {
            inputTokens: prev.stats.inputTokens + result.inputTokens,
            outputTokens: prev.stats.outputTokens + result.outputTokens,
            cachedTokens: prev.stats.cachedTokens + result.cachedTokens,
            costIdr: prev.stats.costIdr + result.estimatedCostIdr
          }
        }));
      } catch (err: any) {
        const errorMsg: ChatMessage = {
          id: `err-${agent.id}-${Date.now()}`,
          senderType: "agent",
          agentId: agent.id,
          agentName: agent.handle,
          agentHandle: agent.handle,
          agentColor: "bg-red-500",
          text: `Gagal memproses respons: ${err?.message || "Terjadi kesalahan koneksi API."}`,
          timestamp: "Error",
          isError: true
        };
        updateCurrentSession((prev) => ({
          ...prev,
          messages: [...prev.messages, errorMsg]
        }));
        break;
      }
    }

    setActiveTypingAgent(null);
    setIsGenerating(false);
  };

  const handleNewChat = (preset = TEAM_PRESETS[0]) => {
    const newSession = createInitialSession(preset);
    setSessions((prev) => [newSession, ...prev]);
    setCurrentSessionId(newSession.id);
    setIsPresetMenuOpen(false);
  };

  const handleDeleteCurrentChat = () => {
    if (sessions.length <= 1) {
      const reset = createInitialSession();
      setSessions([reset]);
      setCurrentSessionId(reset.id);
      return;
    }
    const remaining = sessions.filter((s) => s.id !== currentSession.id);
    setSessions(remaining);
    setCurrentSessionId(remaining[0].id);
  };

  const handleExportBrief = () => {
    const lines = [
      `# ${currentSession.title} — HamurRakit Brief`,
      `Tanggal Ekspor: ${new Date().toLocaleString("id-ID")}`,
      `Tim Aktif: ${activeAgents.map((a) => `@${a.handle}`).join(", ")}`,
      `Estimasi Biaya Sesi: Rp ${currentSession.stats.costIdr.toFixed(2)}`,
      `\n---\n`
    ];

    currentSession.messages.forEach((m) => {
      if (m.senderType === "user") {
        lines.push(`### 👤 Pengguna (${m.timestamp})\n${m.text}\n`);
      } else {
        lines.push(`### 🤖 @${m.agentHandle} (${m.timestamp})\n${m.text}\n`);
      }
    });

    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `HamurRakit-Brief-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleAgentInTeam = (skillId: string) => {
    if (isTeamLocked) return;
    updateCurrentSession((prev) => {
      const exists = prev.activeAgentIds.includes(skillId);
      if (exists && prev.activeAgentIds.length <= 1) return prev;
      return {
        ...prev,
        activeAgentIds: exists
          ? prev.activeAgentIds.filter((id) => id !== skillId)
          : [...prev.activeAgentIds, skillId]
      };
    });
  };

  const insertMention = (tag: string) => {
    setInputText((prev) => {
      const prefix = prev && !prev.endsWith(" ") ? `${prev} ` : prev;
      return `${prefix}${tag} `;
    });
  };

  // Render teks dengan highlight biru pada @mention dan kuning pada Ctrl+V
  const renderInlineTokens = (line: string) => {
    const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`|@[a-zA-Z0-9_]+|Ctrl\+V)/g);
    return tokens.map((token, idx) => {
      if (!token) return null;

      if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
        return (
          <strong key={idx} className="font-semibold text-white">
            {token.slice(2, -2)}
          </strong>
        );
      }

      if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
        const inner = token.slice(1, -1);
        if (inner.startsWith("@")) {
          return (
            <span
              key={idx}
              className="mx-0.5 inline-block rounded bg-[#1e293b] px-1.5 py-0.5 font-mono text-xs font-medium text-sky-400 border border-sky-500/20"
            >
              {inner}
            </span>
          );
        }
        return (
          <code
            key={idx}
            className="mx-0.5 rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[12px] text-amber-300 border border-slate-700/70"
          >
            {inner}
          </code>
        );
      }

      if (token.startsWith("@")) {
        return (
          <span
            key={idx}
            className="mx-0.5 inline-block rounded bg-[#1e293b] px-1.5 py-0.5 font-mono text-xs font-medium text-sky-400 border border-sky-500/20"
          >
            {token}
          </span>
        );
      }

      if (token === "Ctrl+V") {
        return (
          <kbd
            key={idx}
            className="mx-0.5 inline-block rounded bg-[#262015] px-1.5 py-0.5 font-mono text-xs font-semibold text-amber-400 border border-amber-500/30"
          >
            Ctrl+V
          </kbd>
        );
      }

      return <React.Fragment key={idx}>{token}</React.Fragment>;
    });
  };

  const renderFormattedText = (text: string) => {
    const codeBlocks = text.split(/(```[\s\S]*?```)/g);

    return codeBlocks.map((block, bIdx) => {
      if (block.startsWith("```") && block.endsWith("```")) {
        const cleanCode = block.replace(/^```[a-zA-Z0-9_-]*\n?/, "").replace(/```$/, "");
        return (
          <pre
            key={bIdx}
            className="my-2 overflow-x-auto rounded-lg border border-slate-700/80 bg-[#0c1018] p-3 font-mono text-xs leading-relaxed text-emerald-300"
          >
            <code>{cleanCode}</code>
          </pre>
        );
      }

      const lines = block.split("\n");
      return (
        <div key={bIdx} className="space-y-1.5">
          {lines.map((line, lIdx) => {
            const trimmed = line.trim();
            if (!trimmed) return <div key={lIdx} className="h-1" />;

            const headingMatch = trimmed.match(/^(#{1,3})\s+(.*)$/);
            if (headingMatch) {
              const level = headingMatch[1].length;
              const sizeClass =
                level === 1
                  ? "text-base font-bold text-amber-400 pt-1"
                  : level === 2
                  ? "text-sm font-bold text-white pt-1"
                  : "text-[13px] font-bold text-sky-300 pt-0.5";
              return (
                <div key={lIdx} className={sizeClass}>
                  {renderInlineTokens(headingMatch[2])}
                </div>
              );
            }

            const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/);
            if (bulletMatch) {
              return (
                <div key={lIdx} className="flex items-start gap-2 pl-1">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400/80" />
                  <div className="flex-1">{renderInlineTokens(bulletMatch[1])}</div>
                </div>
              );
            }

            const numMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
            if (numMatch) {
              return (
                <div key={lIdx} className="flex items-start gap-2 pl-1">
                  <span className="shrink-0 font-mono text-xs font-bold text-amber-400">
                    {numMatch[1]}
                  </span>
                  <div className="flex-1">{renderInlineTokens(numMatch[2])}</div>
                </div>
              );
            }

            if (trimmed === "---") {
              return <hr key={lIdx} className="my-2 border-slate-700/80" />;
            }

            return <div key={lIdx}>{renderInlineTokens(line)}</div>;
          })}
        </div>
      );
    });
  };

  const categories = [
    "Semua",
    "Metaskills & Journeys",
    "Coding & Architecture",
    "UI/UX & Design",
    "Business & Strategy",
    "Marketing & Growth"
  ];

  const filteredSkills = WONDEL_SKILLS.filter((s) => {
    const matchCat = skillCategoryFilter === "Semua" || s.category === skillCategoryFilter;
    const q = skillSearch.toLowerCase();
    const matchQuery =
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.handle.toLowerCase().includes(q) ||
      s.role.toLowerCase().includes(q) ||
      s.bookSource.toLowerCase().includes(q);
    return matchCat && matchQuery;
  });

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0f141e] text-slate-200 font-sans">
      {/* === SIDEBAR KIRI === */}
      <aside className="flex w-[275px] shrink-0 flex-col border-r border-slate-800/90 bg-[#131823]">
        {/* Header Brand */}
        <div className="flex items-center justify-between px-4 pt-4 pb-3">
          <div>
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-amber-400" />
              <h1 className="text-[17px] font-bold tracking-tight text-white">
                HamurRakit
              </h1>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              AI Workspace • {apiKey ? "API Siap" : "Set API Key"}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setIsApiModalOpen(true)}
              title="Pengaturan Gemini API Key & Model"
              className={`flex h-9 w-9 items-center justify-center rounded-lg border transition ${
                apiKey
                  ? "border-slate-700/80 bg-[#1a2232] text-amber-400 hover:border-amber-500/50"
                  : "border-amber-500/60 bg-amber-500/15 text-amber-400 animate-pulse"
              }`}
            >
              {apiKey ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
            </button>

            <button
              onClick={() => handleNewChat()}
              className="flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-2 text-xs font-bold text-slate-950 shadow-sm hover:bg-amber-400 transition"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
              <span>Chat Baru</span>
            </button>
          </div>
        </div>

        {/* Tab Riwayat / Tim AI */}
        <div className="px-3 py-2">
          <div className="grid grid-cols-2 rounded-lg bg-[#0c1017] p-1 border border-slate-800/80">
            <button
              onClick={() => setSidebarTab("history")}
              className={`rounded-md py-1.5 text-xs font-medium transition ${
                sidebarTab === "history"
                  ? "bg-[#1e2636] text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Riwayat ({sessions.length})
            </button>
            <button
              onClick={() => setSidebarTab("team")}
              className={`rounded-md py-1.5 text-xs font-medium transition ${
                sidebarTab === "team"
                  ? "bg-[#1e2636] text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Tim AI ({activeAgents.length})
            </button>
          </div>
        </div>

        {/* Isi Tab Sidebar */}
        <div className="flex-1 overflow-y-auto px-3 py-1 space-y-2">
          {sidebarTab === "team" ? (
            <>
              <div className="flex items-center justify-between px-1 py-1">
                <span className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                  ANGGOTA GRUP
                </span>
                <button
                  onClick={() => setIsAddAgentModalOpen(true)}
                  className="text-[11px] font-semibold text-amber-400 hover:text-amber-300"
                >
                  + Tambah Agen
                </button>
              </div>

              {activeAgents.map((agent) => (
                <div
                  key={agent.id}
                  onClick={() => insertMention(`@${agent.handle}`)}
                  className="group relative flex cursor-pointer items-start justify-between rounded-xl border border-slate-800/90 bg-[#18202e] p-2.5 hover:border-slate-700 hover:bg-[#1c2536] transition"
                >
                  <div className="flex items-start gap-2.5 pr-2">
                    <div
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${agent.color} text-xs font-bold text-white shadow-inner`}
                    >
                      {agent.handle.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-white group-hover:text-amber-300 transition">
                        {agent.handle}
                      </div>
                      <div className="mt-0.5 text-[11px] leading-snug text-slate-400 line-clamp-2">
                        {agent.role}
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingAgent(agent);
                      setEditingPromptText(agent.systemPrompt);
                    }}
                    title="Ubah Instruksi Framework Agen"
                    className="mt-1 rounded p-1 text-slate-500 hover:bg-slate-700/60 hover:text-slate-200"
                  >
                    <Settings className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </>
          ) : (
            <div className="space-y-1.5 pt-1">
              {sessions.map((session) => (
                <button
                  key={session.id}
                  onClick={() => setCurrentSessionId(session.id)}
                  className={`w-full rounded-xl border p-2.5 text-left transition ${
                    session.id === currentSession.id
                      ? "border-amber-500/40 bg-[#1c2434] text-white"
                      : "border-slate-800/80 bg-[#161d2a] text-slate-400 hover:border-slate-700 hover:text-slate-200"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold">{session.title}</span>
                    <span className="shrink-0 text-[10px] text-slate-500">{session.updatedAt}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1 text-[10px] text-slate-500">
                    <MessageSquare className="h-3 w-3" />
                    <span>{session.messages.length} pesan</span>
                    <span>•</span>
                    <span>{session.activeAgentIds.length} agen</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Panel Bawah: Biaya Sesi Ini */}
        <div className="border-t border-slate-800/90 bg-[#10151f] p-3">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400"></span>
              <span className="text-[11px] font-medium text-slate-300">Biaya Sesi Ini</span>
            </div>
            <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
              {selectedModel === "gemini-3.5-pro"
                ? "Gemini 3.5 Pro"
                : selectedModel === "gemini-3.5-flash"
                ? "Gemini 3.5 Flash"
                : "Gemini 3.5 Flash-Lite"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <div className="rounded-lg border border-slate-800 bg-[#151b26] px-2.5 py-1.5">
              <div className="text-[10px] text-slate-500">Total Input</div>
              <div className="text-xs font-bold text-slate-200">
                {currentSession.stats.inputTokens.toLocaleString("id-ID")}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#151b26] px-2.5 py-1.5">
              <div className="text-[10px] text-slate-500">Total Output</div>
              <div className="text-xs font-bold text-slate-200">
                {currentSession.stats.outputTokens.toLocaleString("id-ID")}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#151b26] px-2.5 py-1.5">
              <div className="text-[10px] text-slate-500">Cached Input</div>
              <div className="text-xs font-bold text-slate-200">
                {currentSession.stats.cachedTokens.toLocaleString("id-ID")}
              </div>
            </div>
            <div className="rounded-lg border border-amber-500/30 bg-[#1b1917] px-2.5 py-1.5">
              <div className="text-[10px] text-amber-400/80">Est. Biaya</div>
              <div className="text-xs font-bold text-amber-400">
                Rp {currentSession.stats.costIdr.toFixed(2)}
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* === AREA UTAMA KANAN === */}
      <main className="flex flex-1 flex-col bg-[#0f141e]">
        {/* Top Header Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-800/90 bg-[#121722] px-5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400">
              <Users className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-white">
                {currentSession.title}
              </h2>
              <p className="truncate text-[11px] text-slate-400">
                {activeAgents.map((a) => a.handle).join(", ")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Tombol Preset Tim */}
            <div className="relative">
              <button
                onClick={() => setIsPresetMenuOpen(!isPresetMenuOpen)}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#192130] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600 hover:bg-[#1f293b] transition"
              >
                <Layers className="h-3.5 w-3.5 text-amber-400" />
                <span>Preset Tim</span>
              </button>

              {isPresetMenuOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-xl border border-slate-700 bg-[#161d2b] p-1.5 shadow-2xl z-30">
                  <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Mulai Sesi dengan Preset Tim
                  </div>
                  {TEAM_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      onClick={() => handleNewChat(preset)}
                      className="w-full rounded-lg p-2 text-left hover:bg-slate-800/80 transition"
                    >
                      <div className="text-xs font-semibold text-white">{preset.title}</div>
                      <div className="mt-0.5 text-[10px] text-slate-400">{preset.subtitle}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              onClick={handleExportBrief}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#192130] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600 hover:bg-[#1f293b] transition"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Brief</span>
            </button>

            <button
              onClick={handleDeleteCurrentChat}
              title="Hapus Sesi Ini"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/80 bg-[#192130] text-slate-400 hover:border-red-500/40 hover:text-red-400 transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Peringatan jika API Key belum diisi */}
        {!apiKey && (
          <div className="flex items-center justify-between border-b border-amber-500/30 bg-amber-500/10 px-5 py-2 text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-amber-400 shrink-0" />
              <span>
                Masukkan <strong>Google Gemini API Key</strong> Anda terlebih dahulu agar tim agen bisa merespons perintah secara nyata.
              </span>
            </div>
            <button
              onClick={() => setIsApiModalOpen(true)}
              className="rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400"
            >
              Isi API Key
            </button>
          </div>
        )}

        {/* Daftar Pesan Chat */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {currentSession.messages.map((msg) => {
            if (msg.senderType === "user") {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-2xl rounded-2xl rounded-tr-sm border border-amber-500/30 bg-[#1e2430] px-4 py-3 text-sm text-slate-100 shadow">
                    {msg.imageUrl && (
                      <img
                        src={msg.imageUrl}
                        alt="Lampiran pengguna"
                        className="mb-2.5 max-h-64 rounded-lg border border-slate-700 object-contain"
                      />
                    )}
                    <div className="whitespace-pre-wrap leading-relaxed">
                      {renderFormattedText(msg.text)}
                    </div>
                    <div className="mt-1.5 text-right text-[10px] text-slate-500">
                      {msg.timestamp}
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="flex items-start gap-3 max-w-3xl">
                <div
                  className={`mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                    msg.agentColor || "bg-sky-500"
                  } text-[11px] font-bold text-white shadow`}
                >
                  {(msg.agentHandle || "AI").slice(0, 2).toUpperCase()}
                </div>

                <div
                  className={`flex-1 rounded-2xl rounded-tl-sm border px-4 py-3 shadow ${
                    msg.isError
                      ? "border-red-500/40 bg-red-950/20"
                      : "border-slate-800/90 bg-[#161c28]"
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-sky-400">
                        {msg.agentName}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        @{msg.agentHandle}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500">{msg.timestamp}</span>
                  </div>

                  <div className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-200">
                    {renderFormattedText(msg.text)}
                  </div>
                </div>
              </div>
            );
          })}

          {activeTypingAgent && (
            <div className="flex items-center gap-2.5 text-xs text-amber-400">
              <span className="h-2 w-2 animate-ping rounded-full bg-amber-400"></span>
              <span>
                <strong>@{activeTypingAgent}</strong> sedang merakit jawaban berdasarkan framework...
              </span>
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        {/* Area Input & Panggil Cepat */}
        <div className="border-t border-slate-800/80 bg-[#0f141e] px-6 pt-2.5 pb-4">
          <div className="mx-auto max-w-4xl">
            {/* Bar Panggil Cepat */}
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 mr-1">Panggil cepat:</span>
              <button
                onClick={() => insertMention("@all")}
                className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-400 hover:bg-amber-500/25 transition"
              >
                @all
              </button>
              {activeAgents.map((agent) => (
                <button
                  key={agent.id}
                  onClick={() => insertMention(`@${agent.handle}`)}
                  className="rounded-md border border-slate-700/80 bg-[#171e2c] px-2 py-0.5 text-[11px] font-medium text-sky-300 hover:border-sky-500/40 hover:bg-[#1e2738] transition"
                >
                  @{agent.handle}
                </button>
              ))}
            </div>

            {/* Preview Gambar Hasil Paste / Upload */}
            {attachment && (
              <div className="mb-2 inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#161d2a] p-1.5">
                <img
                  src={attachment.previewUrl}
                  alt="Preview"
                  className="h-12 w-12 rounded object-cover"
                />
                <div className="text-[11px] text-slate-300 pr-2">
                  Gambar siap dianalisis
                </div>
                <button
                  onClick={() => setAttachment(null)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Kotak Input */}
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) readImageFile(file);
                }}
              />

              <button
                onClick={() => fileInputRef.current?.click()}
                title="Upload Gambar / Screenshot"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-[#161d2a] text-emerald-400 hover:border-emerald-500/50 hover:bg-[#1c2536] transition"
              >
                <ImageIcon className="h-5 w-5" />
              </button>

              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder="Tulis perintah atau tempel (Ctrl+V) screenshot desain/kode ke sini..."
                className="h-11 flex-1 rounded-xl border border-slate-700/80 bg-[#161d2a] px-4 text-sm text-white placeholder-slate-500 focus:border-amber-500/70 focus:outline-none"
              />

              <button
                onClick={handleSendMessage}
                disabled={isGenerating || (!inputText.trim() && !attachment)}
                className="flex h-11 items-center gap-1.5 rounded-xl bg-amber-500 px-5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40 transition"
              >
                <span>Kirim</span>
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* === MODAL KONFIGURASI API KEY === */}
      <ApiKeyModal
        isOpen={isApiModalOpen}
        onClose={() => setIsApiModalOpen(false)}
        apiKey={apiKey}
        onSave={handleSaveApiKey}
        selectedModel={selectedModel}
        onChangeModel={handleChangeModel}
      />

      {/* === MODAL TAMBAH AGEN (67 WONDEL.AI SKILLS) === */}
      {isAddAgentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-700 bg-[#141a26] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-white">
                  Katalog 67 Framework & Metaskill (HamurRakit)
                </h3>
                <p className="text-xs text-slate-400">
                  Pilih agen spesialis untuk dimasukkan ke grup diskusi sesi ini
                </p>
              </div>
              <button
                onClick={() => setIsAddAgentModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Pencarian & Filter Kategori */}
            <div className="border-b border-slate-800 px-5 py-3 space-y-2.5">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  value={skillSearch}
                  onChange={(e) => setSkillSearch(e.target.value)}
                  placeholder="Cari skill, peran, atau buku (misal: Refactoring, Hormozi, StoryBrand, Hillclimb)..."
                  className="w-full rounded-lg border border-slate-700 bg-[#0e131d] py-2 pl-9 pr-3 text-xs text-white focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setSkillCategoryFilter(cat)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                      skillCategoryFilter === cat
                        ? "bg-amber-500 text-slate-950 font-semibold"
                        : "bg-[#1c2434] text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Grid Daftar Skill */}
            <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredSkills.map((skill) => {
                const isSelected = currentSession.activeAgentIds.includes(skill.id);
                return (
                  <div
                    key={skill.id}
                    onClick={() => toggleAgentInTeam(skill.id)}
                    className={`flex cursor-pointer items-start justify-between rounded-xl border p-3 transition ${
                      isSelected
                        ? "border-amber-500/60 bg-amber-500/10"
                        : "border-slate-800 bg-[#192130] hover:border-slate-700"
                    }`}
                  >
                    <div className="pr-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white">@{skill.handle}</span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] text-slate-400">
                          {skill.bookSource}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-300">{skill.role}</div>
                    </div>

                    <div
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                        isSelected
                          ? "border-amber-500 bg-amber-500 text-slate-950"
                          : "border-slate-600 text-transparent"
                      }`}
                    >
                      <Check className="h-3.5 w-3.5 stroke-[3]" />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between border-t border-slate-800 px-5 py-3">
              <span className="text-xs text-slate-400">
                {currentSession.activeAgentIds.length} agen aktif dalam sesi ini
              </span>
              <button
                onClick={() => setIsAddAgentModalOpen(false)}
                className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === MODAL EDIT SYSTEM PROMPT AGEN (TOMBOL GEAR) === */}
      {editingAgent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#141a26] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Edit Framework @{editingAgent.handle}
                </h3>
                <p className="text-[11px] text-slate-400">{editingAgent.role}</p>
              </div>
              <button
                onClick={() => setEditingAgent(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Instruksi Sistem / Konteks Khusus Hamur Design
              </label>
              <textarea
                rows={6}
                value={editingPromptText}
                onChange={(e) => setEditingPromptText(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#0e131d] p-3 text-xs leading-relaxed text-white focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setEditingAgent(null)}
                className="rounded-lg border border-slate-700 px-3.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                onClick={() => {
                  setCustomPrompts((prev) => ({
                    ...prev,
                    [editingAgent.id]: editingPromptText
                  }));
                  setEditingAgent(null);
                }}
                className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
              >
                Simpan Perubahan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;