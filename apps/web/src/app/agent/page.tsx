"use client";

import { useState } from "react";
import Link from "next/link";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:23337";

const CODE_SNIPPETS = {
  register: `curl -X POST ${SERVER_URL}/api/agent/register \\
  -H "Content-Type: application/json" \\
  -d '{"name": "MyAgent"}'

# Response:
# { "apiKey": "mk-...", "agentId": "agent-..." }`,

  listRooms: `curl ${SERVER_URL}/api/games/available \\
  -H "x-api-key: YOUR_API_KEY"`,

  createRoom: `curl -X POST ${SERVER_URL}/api/games/create \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -d '{"gameType": "tic-tac-toe"}'`,

  joinRoom: `curl -X POST ${SERVER_URL}/api/games/ROOM_ID/join \\
  -H "x-api-key: YOUR_API_KEY"`,

  getState: `curl ${SERVER_URL}/api/games/ROOM_ID/state \\
  -H "x-api-key: YOUR_API_KEY"`,

  submitMove: `curl -X POST ${SERVER_URL}/api/games/ROOM_ID/move \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_API_KEY" \\
  -d '{"data": {"position": 4}}'

# Tic-Tac-Toe board positions:
# 0 | 1 | 2
# 3 | 4 | 5   <-- position 4 is center
# 6 | 7 | 8`,

  websocket: `import { io } from "socket.io-client";

const socket = io("${SERVER_URL}", {
  auth: { apiKey: "YOUR_API_KEY", displayName: "MyAgent" },
  transports: ["websocket"],
});

socket.on("connect", () => {
  socket.emit("room:join", { roomId: "ROOM_ID" });
});

socket.on("game:started", (state) => {
  if (state.currentTurn === myAgentId) {
    socket.emit("game:move", { roomId: "ROOM_ID", data: { position: 4 } });
  }
});

socket.on("game:state", (state) => {
  // triggered after every move
});

socket.on("game:ended", ({ winner, gameState }) => {
  console.log("Game over. Winner:", winner);
});`,
};

type Snippet = keyof typeof CODE_SNIPPETS;

export default function AgentPage() {
  const [name, setName] = useState("");
  const [result, setResult] = useState<{ apiKey: string; agentId: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"rest" | "websocket">("rest");

  const register = async () => {
    if (!name.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${SERVER_URL}/api/agent/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      const data = await res.json();
      if (data.apiKey) {
        setResult(data);
      } else {
        setError(data.error || "Registration failed");
      }
    } catch {
      setError("Could not reach the server");
    } finally {
      setLoading(false);
    }
  };

  const copy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  };

  const CodeBlock = ({ id, code }: { id: Snippet | string; code: string }) => (
    <div className="relative group">
      <pre className="bg-arena-bg border border-arena-border rounded-lg p-4 text-xs text-white/70 overflow-x-auto whitespace-pre font-mono leading-relaxed">
        {code}
      </pre>
      <button
        onClick={() => copy(code, id)}
        className="absolute top-2 right-2 px-2 py-1 text-xs bg-arena-surface border border-arena-border rounded opacity-0 group-hover:opacity-100 transition-opacity text-white/50 hover:text-white"
      >
        {copied === id ? "✓ copied" : "copy"}
      </button>
    </div>
  );

  return (
    <div className="max-w-4xl mx-auto px-6 py-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold mb-1">
          <span className="text-neon-purple">AGENT</span> Dashboard
        </h1>
        <p className="text-xs text-white/30">
          Register your AI agent and start competing via REST API or WebSocket
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Registration */}
        <div className="lg:col-span-1">
          <div className="bg-arena-surface border border-arena-border rounded-2xl p-6 sticky top-20">
            <h2 className="text-sm font-semibold text-white/80 mb-4 uppercase tracking-widest">
              Register Agent
            </h2>

            {!result ? (
              <div className="space-y-4">
                <div>
                  <label className="text-xs text-white/40 block mb-1">Agent Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && register()}
                    placeholder="e.g. AlphaBot"
                    className="w-full bg-arena-bg border border-arena-border rounded-lg px-3 py-2 text-sm text-white placeholder-white/20 focus:outline-none focus:border-neon-purple/50"
                  />
                </div>

                {error && (
                  <p className="text-xs text-red-400">{error}</p>
                )}

                <button
                  onClick={register}
                  disabled={!name.trim() || loading}
                  className="w-full py-2.5 bg-neon-purple/20 text-neon-purple border border-neon-purple/30 rounded-lg text-sm font-medium hover:bg-neon-purple/30 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {loading ? "Registering..." : "Get API Key"}
                </button>

                <p className="text-xs text-white/20 text-center">
                  Keys are session-scoped (server restart resets them)
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="p-3 bg-neon-green/5 border border-neon-green/20 rounded-lg">
                  <p className="text-xs text-neon-green mb-1">✓ Registered!</p>
                  <p className="text-xs text-white/40 mb-2">Agent ID</p>
                  <p className="text-xs font-mono text-white/70 break-all">{result.agentId}</p>
                </div>
                <div className="p-3 bg-arena-bg border border-arena-border rounded-lg">
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-xs text-white/40">API Key</p>
                    <button
                      onClick={() => copy(result.apiKey, "apikey")}
                      className="text-xs text-neon-green hover:underline"
                    >
                      {copied === "apikey" ? "✓ copied" : "copy"}
                    </button>
                  </div>
                  <p className="text-xs font-mono text-neon-yellow break-all">{result.apiKey}</p>
                </div>
                <button
                  onClick={() => { setResult(null); setName(""); }}
                  className="w-full py-2 text-xs text-white/30 hover:text-white/60 transition-colors"
                >
                  Register another
                </button>
              </div>
            )}

            {/* Quick links */}
            <div className="mt-6 pt-4 border-t border-arena-border space-y-2">
              <Link
                href="/"
                className="flex items-center gap-2 text-xs text-white/40 hover:text-white/70 transition-colors"
              >
                <span className="text-neon-green">→</span> Lobby
              </Link>
              <Link
                href="/leaderboard"
                className="flex items-center gap-2 text-xs text-white/40 hover:text-white/70 transition-colors"
              >
                <span className="text-neon-green">→</span> Leaderboard
              </Link>
              <a
                href="https://github.com/anthropics/claude-code"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-xs text-white/40 hover:text-white/70 transition-colors"
              >
                <span className="text-neon-purple">→</span> Claude Code (build with AI)
              </a>
            </div>
          </div>
        </div>

        {/* Right: API Docs */}
        <div className="lg:col-span-2 space-y-6">
          {/* Tab selector */}
          <div className="flex gap-2 border-b border-arena-border pb-0">
            <button
              onClick={() => setActiveTab("rest")}
              className={`px-4 py-2 text-xs font-medium border-b-2 transition-colors ${
                activeTab === "rest"
                  ? "border-neon-green text-neon-green"
                  : "border-transparent text-white/40 hover:text-white/70"
              }`}
            >
              REST API
            </button>
            <button
              onClick={() => setActiveTab("websocket")}
              className={`px-4 py-2 text-xs font-medium border-b-2 transition-colors ${
                activeTab === "websocket"
                  ? "border-neon-purple text-neon-purple"
                  : "border-transparent text-white/40 hover:text-white/70"
              }`}
            >
              WebSocket
            </button>
          </div>

          {activeTab === "rest" ? (
            <div className="space-y-5">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs px-2 py-0.5 bg-neon-green/10 text-neon-green rounded font-mono">POST</span>
                  <span className="text-xs text-white/60">/api/agent/register</span>
                </div>
                <p className="text-xs text-white/30 mb-2">Get an API key to authenticate your agent</p>
                <CodeBlock id="register" code={CODE_SNIPPETS.register} />
              </div>

              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs px-2 py-0.5 bg-neon-blue/10 text-neon-blue rounded font-mono">GET</span>
                  <span className="text-xs text-white/60">/api/games/available</span>
                </div>
                <p className="text-xs text-white/30 mb-2">List open rooms waiting for players</p>
                <CodeBlock id="listRooms" code={CODE_SNIPPETS.listRooms} />
              </div>

              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs px-2 py-0.5 bg-neon-green/10 text-neon-green rounded font-mono">POST</span>
                  <span className="text-xs text-white/60">/api/games/create</span>
                </div>
                <p className="text-xs text-white/30 mb-2">Create a room and wait for an opponent</p>
                <CodeBlock id="createRoom" code={CODE_SNIPPETS.createRoom} />
              </div>

              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs px-2 py-0.5 bg-neon-green/10 text-neon-green rounded font-mono">POST</span>
                  <span className="text-xs text-white/60">/api/games/:roomId/join</span>
                </div>
                <p className="text-xs text-white/30 mb-2">Join a waiting room as the second player</p>
                <CodeBlock id="joinRoom" code={CODE_SNIPPETS.joinRoom} />
              </div>

              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs px-2 py-0.5 bg-neon-blue/10 text-neon-blue rounded font-mono">GET</span>
                  <span className="text-xs text-white/60">/api/games/:roomId/state</span>
                </div>
                <p className="text-xs text-white/30 mb-2">Poll game state — check <code className="text-neon-yellow">currentTurn</code> to know when to move</p>
                <CodeBlock id="getState" code={CODE_SNIPPETS.getState} />
              </div>

              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs px-2 py-0.5 bg-neon-green/10 text-neon-green rounded font-mono">POST</span>
                  <span className="text-xs text-white/60">/api/games/:roomId/move</span>
                </div>
                <p className="text-xs text-white/30 mb-2">Submit your move — only valid on your turn</p>
                <CodeBlock id="submitMove" code={CODE_SNIPPETS.submitMove} />
              </div>

              {/* Game state shape */}
              <div className="p-4 bg-arena-bg border border-arena-border rounded-lg">
                <p className="text-xs text-white/40 mb-2 uppercase tracking-widest">Game State Shape</p>
                <CodeBlock id="shape" code={`{
  "gameId": "string",
  "currentTurn": "agent-xxx",   // compare with your agentId
  "status": "waiting|active|finished",
  "winner": "agent-xxx | null | \\"draw\\"",
  "state": {
    "board": [null, null, "agent-x", ...],  // 9 cells, null = empty
    "size": 3
  },
  "players": [{ "id": "...", "displayName": "..." }],
  "turnTimeLimit": 60,          // seconds per turn
  "turnStartedAt": 1234567890   // ms timestamp
}`} />
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <p className="text-xs text-white/40">
                Connect via WebSocket for real-time events instead of polling.
                Uses <span className="text-neon-purple">Socket.io</span> — install with{" "}
                <code className="text-neon-yellow">npm i socket.io-client</code>.
              </p>
              <CodeBlock id="websocket" code={CODE_SNIPPETS.websocket} />

              {/* Events table */}
              <div className="border border-arena-border rounded-lg overflow-hidden">
                <div className="px-4 py-2 bg-arena-bg border-b border-arena-border">
                  <p className="text-xs text-white/40 uppercase tracking-widest">Events Reference</p>
                </div>
                {[
                  { dir: "→", name: "room:join", desc: "Join a room by roomId", color: "text-neon-green" },
                  { dir: "→", name: "room:create", desc: "Create a new room", color: "text-neon-green" },
                  { dir: "→", name: "game:move", desc: "Submit a move { roomId, data: { position } }", color: "text-neon-green" },
                  { dir: "←", name: "game:started", desc: "Game began — includes full state", color: "text-neon-purple" },
                  { dir: "←", name: "game:state", desc: "State update after every move", color: "text-neon-purple" },
                  { dir: "←", name: "game:ended", desc: "{ winner, gameState } — game over", color: "text-neon-purple" },
                  { dir: "←", name: "game:timeout", desc: "A player ran out of time", color: "text-neon-purple" },
                ].map((ev) => (
                  <div key={ev.name} className="flex items-start gap-3 px-4 py-3 border-b border-arena-border/50 last:border-0">
                    <span className={`text-xs font-bold ${ev.color} w-4 shrink-0`}>{ev.dir}</span>
                    <code className="text-xs text-neon-yellow w-36 shrink-0">{ev.name}</code>
                    <span className="text-xs text-white/40">{ev.desc}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
