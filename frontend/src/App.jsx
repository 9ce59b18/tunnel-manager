import React, { useState, useEffect } from 'react';
import { Plus, Trash2, Play, Square, Terminal, Copy, Check, Download, LogOut, Key, AlertTriangle } from 'lucide-react';

const API_URL = 'http://localhost:8000/api';

export default function SSHTunnelManager() {
  const [token, setToken] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [tunnels, setTunnels] = useState([]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTunnel, setNewTunnel] = useState({
    name: '',
    exposed_port: '',
    description: ''
  });
  const [copiedId, setCopiedId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const storedToken = sessionStorage.getItem('token');
    if (storedToken) {
      setToken(storedToken);
    }
  }, []);

  useEffect(() => {
    if (token) {
      loadTunnels();
    }
  }, [token]);

  const apiCall = async (endpoint, options = {}) => {
    const headers = {
      'Content-Type': 'application/json',
      ...(token && { 'Authorization': `Bearer ${token}` })
    };

    const response = await fetch(`${API_URL}${endpoint}`, {
      ...options,
      headers: { ...headers, ...options.headers }
    });

    if (response.status === 401) {
      setToken('');
      sessionStorage.removeItem('token');
      throw new Error('Unauthorized');
    }

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'API Error');
    }

    return response.json();
  };

  const login = async (e) => {
    e?.preventDefault?.();
    setError('');
    setLoading(true);

    try {
      const data = await apiCall('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });

      setToken(data.access_token);
      sessionStorage.setItem('token', data.access_token);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const logout = () => {
    setToken('');
    sessionStorage.removeItem('token');
    setTunnels([]);
  };

  const loadTunnels = async () => {
    try {
      const data = await apiCall('/tunnels');
      setTunnels(data);
    } catch (err) {
      console.error('Failed to load tunnels:', err);
    }
  };

  const createTunnel = async () => {
    if (!newTunnel.name || !newTunnel.exposed_port) {
      setError('Bitte Name und Port angeben');
      return;
    }

    setLoading(true);
    setError('');

    try {
      await apiCall('/tunnels', {
        method: 'POST',
        body: JSON.stringify({
          name: newTunnel.name,
          exposed_port: parseInt(newTunnel.exposed_port),
          description: newTunnel.description || null
        })
      });

      setNewTunnel({ name: '', exposed_port: '', description: '' });
      setShowAddForm(false);
      await loadTunnels();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const deleteTunnel = async (id) => {
    if (!confirm('Tunnel wirklich löschen?')) return;

    try {
      await apiCall(`/tunnels/${id}`, { method: 'DELETE' });
      await loadTunnels();
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleTunnel = async (tunnel) => {
    setLoading(true);
    try {
      if (tunnel.status === 'running') {
        await apiCall(`/tunnels/${tunnel.id}/stop`, { method: 'POST' });
      } else {
        await apiCall(`/tunnels/${tunnel.id}/start`, { method: 'POST' });
      }
      await loadTunnels();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (text, id) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const downloadFile = (filename, content) => {
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!token) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center p-6 overflow-hidden relative">
        <style>{`
          @keyframes slide-in {
            from { opacity: 0; transform: translateY(20px); }
            to { opacity: 1; transform: translateY(0); }
          }
          @keyframes shimmer {
            0% { background-position: -200% center; }
            100% { background-position: 200% center; }
          }
          .animate-slide-in { animation: slide-in 0.5s ease-out forwards; }
          .loading-shimmer {
            background: linear-gradient(90deg, transparent, rgba(255,255,255,0.1), transparent);
            background-size: 200% 100%;
            animation: shimmer 2s infinite;
          }
        `}</style>
        
        <div className="bg-gray-900 rounded-3xl p-8 w-full max-w-md border border-gray-800 relative z-10 animate-slide-in">
          <h1 className="text-3xl font-bold text-center text-white mb-8">
            SSH Tunnel Manager
          </h1>
          
          {error && (
            <div className="mb-4 p-3 bg-red-950 border border-red-800 rounded-2xl text-red-400 text-sm animate-slide-in">
              {error}
            </div>
          )}

          <div className="space-y-5">
            <div className="group">
              <label className="block text-sm font-medium mb-2 text-gray-400 transition-colors group-focus-within:text-white">Username</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && login(e)}
                className="w-full bg-gray-800 border border-gray-700 rounded-2xl px-4 py-3 focus:outline-none focus:border-gray-500 text-white transition-all duration-300 focus:scale-[1.02]"
                placeholder="admin"
              />
            </div>
            <div className="group">
              <label className="block text-sm font-medium mb-2 text-gray-400 transition-colors group-focus-within:text-white">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && login(e)}
                className="w-full bg-gray-800 border border-gray-700 rounded-2xl px-4 py-3 focus:outline-none focus:border-gray-500 text-white transition-all duration-300 focus:scale-[1.02]"
                placeholder="••••••••"
              />
            </div>
            <button
              onClick={login}
              disabled={loading}
              className="w-full bg-white hover:bg-gray-200 text-gray-900 font-medium px-6 py-3 rounded-2xl transition-all duration-300 disabled:opacity-50 hover:scale-[1.02] active:scale-95 relative overflow-hidden"
            >
              {loading && <div className="absolute inset-0 loading-shimmer"></div>}
              <span className="relative">{loading ? 'Loading...' : 'Login'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-950 p-6 relative overflow-hidden">
      <style>{`
        @keyframes fade-in {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes pulse-ring {
          0% { transform: scale(0.95); opacity: 1; }
          50% { transform: scale(1); opacity: 0.7; }
          100% { transform: scale(0.95); opacity: 1; }
        }
        @keyframes shimmer {
          0% { background-position: -200% center; }
          100% { background-position: 200% center; }
        }
        .animate-fade-in { animation: fade-in 0.5s ease-out forwards; }
        .animate-pulse-ring { animation: pulse-ring 2s ease-in-out infinite; }
        .loading-shimmer {
          background: linear-gradient(90deg, transparent, rgba(255,255,255,0.1), transparent);
          background-size: 200% 100%;
          animation: shimmer 2s infinite;
        }
        .tunnel-card {
          transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .tunnel-card:hover {
          transform: translateY(-4px);
        }
      `}</style>

      <div className="max-w-7xl mx-auto relative z-10">
        <div className="mb-8 flex items-center justify-between animate-fade-in">
          <div>
            <h1 className="text-4xl font-bold mb-2 text-white">
              SSH Tunnel Manager
            </h1>
            <p className="text-gray-500">Self-hosted Reverse SSH Tunnels mit Auto-Deploy</p>
          </div>
          <button
            onClick={logout}
            className="flex items-center gap-2 bg-gray-900 hover:bg-gray-800 border border-gray-800 text-white px-5 py-2.5 rounded-2xl transition-all duration-300 hover:scale-105 active:scale-95"
          >
            <LogOut size={20} />
            Logout
          </button>
        </div>

        {error && (
          <div className="mb-6 p-4 bg-red-950 border border-red-800 rounded-2xl text-red-400 text-sm animate-fade-in">
            {error}
          </div>
        )}

        <button
          onClick={() => setShowAddForm(!showAddForm)}
          className="mb-6 flex items-center gap-2 bg-white hover:bg-gray-200 text-gray-900 font-medium px-5 py-2.5 rounded-2xl transition-all duration-300 hover:scale-105 active:scale-95"
        >
          <Plus size={20} className={`transition-transform duration-300 ${showAddForm ? 'rotate-45' : ''}`} />
          Neuer Tunnel
        </button>

        {showAddForm && (
          <div className="bg-gray-900 border border-gray-800 rounded-3xl p-6 mb-6 animate-fade-in">
            <h2 className="text-xl font-semibold mb-4 text-white">Tunnel erstellen</h2>
            <div className="space-y-4">
              <div className="group">
                <label className="block text-sm font-medium mb-2 text-gray-400 transition-colors group-focus-within:text-white">Name</label>
                <input
                  type="text"
                  value={newTunnel.name}
                  onChange={(e) => setNewTunnel({ ...newTunnel, name: e.target.value })}
                  className="w-full bg-gray-800 border border-gray-700 rounded-2xl px-4 py-3 focus:outline-none focus:border-gray-500 text-white transition-all duration-300 focus:scale-[1.01]"
                  placeholder="z.B. Web Service"
                />
              </div>
              <div className="group">
                <label className="block text-sm font-medium mb-2 text-gray-400 transition-colors group-focus-within:text-white">Exposed Port</label>
                <input
                  type="number"
                  value={newTunnel.exposed_port}
                  onChange={(e) => setNewTunnel({ ...newTunnel, exposed_port: e.target.value })}
                  className="w-full bg-gray-800 border border-gray-700 rounded-2xl px-4 py-3 focus:outline-none focus:border-gray-500 text-white transition-all duration-300 focus:scale-[1.01]"
                  placeholder="z.B. 8080"
                />
              </div>
              <div className="group">
                <label className="block text-sm font-medium mb-2 text-gray-400 transition-colors group-focus-within:text-white">Beschreibung (optional)</label>
                <input
                  type="text"
                  value={newTunnel.description}
                  onChange={(e) => setNewTunnel({ ...newTunnel, description: e.target.value })}
                  className="w-full bg-gray-800 border border-gray-700 rounded-2xl px-4 py-3 focus:outline-none focus:border-gray-500 text-white transition-all duration-300 focus:scale-[1.01]"
                  placeholder="Beschreibung des Services"
                />
              </div>
              <div className="flex gap-3">
                <button
                  onClick={createTunnel}
                  disabled={loading}
                  className="bg-white hover:bg-gray-200 text-gray-900 font-medium px-5 py-2.5 rounded-2xl transition-all duration-300 disabled:opacity-50 hover:scale-105 active:scale-95 relative overflow-hidden"
                >
                  {loading && <div className="absolute inset-0 loading-shimmer"></div>}
                  <span className="relative">{loading ? 'Erstelle...' : 'Erstellen'}</span>
                </button>
                <button
                  onClick={() => setShowAddForm(false)}
                  className="bg-gray-800 hover:bg-gray-700 border border-gray-700 text-white px-5 py-2.5 rounded-2xl transition-all duration-300 hover:scale-105 active:scale-95"
                >
                  Abbrechen
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="grid gap-6">
          {tunnels.map((tunnel, index) => (
            <div key={tunnel.id} className="bg-gray-900 border border-gray-800 rounded-3xl overflow-hidden tunnel-card animate-fade-in" style={{animationDelay: `${index * 0.1}s`}}>
              <div className="p-6">
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <h3 className="text-xl font-semibold mb-1 text-white">{tunnel.name}</h3>
                    {tunnel.description && (
                      <p className="text-gray-500 text-sm">{tunnel.description}</p>
                    )}
                    <p className="text-gray-600 text-xs font-mono mt-1">{tunnel.id}</p>
                    <div className="flex items-center gap-2 mt-2">
                      <span className={`px-3 py-1 rounded-xl text-xs font-medium border transition-all duration-300 ${
                        tunnel.status === 'running' 
                          ? 'bg-green-950 border-green-800 text-green-400 animate-pulse-ring' 
                          : 'bg-gray-800 border-gray-700 text-gray-400'
                      }`}>
                        {tunnel.status === 'running' ? 'Running' : 'Stopped'}
                      </span>
                      <span className="px-3 py-1 rounded-xl text-xs font-medium bg-gray-800 border border-gray-700 text-gray-400 flex items-center gap-1">
                        <Key size={12} /> ED25519
                      </span>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => downloadFile(`tunnel-${tunnel.id}-key`, tunnel.private_key)}
                      className="p-2.5 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-xl transition-all duration-300 hover:scale-110 active:scale-95 text-white"
                      title="Private Key downloaden"
                    >
                      <Download size={20} />
                    </button>
                    <button
                      onClick={() => toggleTunnel(tunnel)}
                      disabled={loading}
                      className="p-2.5 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-xl transition-all duration-300 disabled:opacity-50 hover:scale-110 active:scale-95 text-white"
                    >
                      {tunnel.status === 'running' ? <Square size={20} /> : <Play size={20} />}
                    </button>
                    <button
                      onClick={() => deleteTunnel(tunnel.id)}
                      className="p-2.5 bg-red-950 hover:bg-red-900 border border-red-800 rounded-xl transition-all duration-300 hover:scale-110 active:scale-95 text-red-400"
                    >
                      <Trash2 size={20} />
                    </button>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-4 mb-4">
                  <div className="bg-gray-800 border border-gray-700 rounded-2xl p-4 transition-all duration-300 hover:border-gray-600">
                    <div className="text-xs text-gray-500 mb-1">SSH Port</div>
                    <div className="font-mono text-lg text-white">{tunnel.ssh_port}</div>
                  </div>
                  <div className="bg-gray-800 border border-gray-700 rounded-2xl p-4 transition-all duration-300 hover:border-gray-600">
                    <div className="text-xs text-gray-500 mb-1">Exposed Port</div>
                    <div className="font-mono text-lg text-white">{tunnel.exposed_port}</div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <div className="text-sm text-gray-400 font-medium">SSH Command</div>
                      <button
                        onClick={async () => {
                          const info = await apiCall(`/tunnels/${tunnel.id}/connection-info`);
                          copyToClipboard(info.ssh_command, `ssh-${tunnel.id}`);
                        }}
                        className="text-xs flex items-center gap-1 text-white bg-gray-800 hover:bg-gray-700 border border-gray-700 px-3 py-1.5 rounded-xl transition-all duration-300 hover:scale-105 active:scale-95"
                      >
                        {copiedId === `ssh-${tunnel.id}` ? (
                          <><Check size={14} /> Kopiert</>
                        ) : (
                          <><Copy size={14} /> Kopieren</>
                        )}
                      </button>
                    </div>
                    <div className="bg-gray-800 border border-gray-700 rounded-xl p-3 font-mono text-xs overflow-x-auto text-gray-300">
                      ssh -M 0 -N -R {tunnel.exposed_port}:localhost:YOUR_LOCAL_PORT -i ./tunnel-{tunnel.id}-key -l tunnel -J SERVER_IP:{tunnel.ssh_port}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <div className="text-sm text-gray-400 font-medium">AutoSSH Command (empfohlen)</div>
                      <button
                        onClick={async () => {
                          const info = await apiCall(`/tunnels/${tunnel.id}/connection-info`);
                          copyToClipboard(info.autossh_command, `autossh-${tunnel.id}`);
                        }}
                        className="text-xs flex items-center gap-1 text-white bg-gray-800 hover:bg-gray-700 border border-gray-700 px-3 py-1.5 rounded-xl transition-all duration-300 hover:scale-105 active:scale-95"
                      >
                        {copiedId === `autossh-${tunnel.id}` ? (
                          <><Check size={14} /> Kopiert</>
                        ) : (
                          <><Copy size={14} /> Kopieren</>
                        )}
                      </button>
                    </div>
                    <div className="flex flex-row gap-2 text-gray-500 items-center mb-2">
                      <AlertTriangle size={16} />
                      <span className="text-sm font-medium">Add this to crontab to be persistent after boot!</span>
                    </div>
                    <div className="bg-gray-800 border border-gray-700 rounded-xl p-3 font-mono text-xs overflow-x-auto text-gray-300">
                      autossh -M 0 -o "ServerAliveInterval 30" -o "ServerAliveCountMax 3" -N -R {tunnel.exposed_port}:localhost:YOUR_LOCAL_PORT -i ./tunnel-{tunnel.id}-key -l tunnel -J SERVER_IP:{tunnel.ssh_port}
                    </div>
                  </div>

                  <details className="bg-gray-800 border border-gray-700 rounded-xl group">
                    <summary className="cursor-pointer p-3 hover:bg-gray-750 rounded-xl flex items-center gap-2 text-white transition-all duration-300">
                      <Key size={16} />
                      <span className="text-sm font-medium">Public Key</span>
                    </summary>
                    <div className="p-3 pt-0">
                      <div className="flex justify-end mb-2">
                        <button
                          onClick={() => copyToClipboard(tunnel.public_key, `pub-${tunnel.id}`)}
                          className="text-xs flex items-center gap-1 text-white bg-gray-700 hover:bg-gray-600 border border-gray-600 px-3 py-1.5 rounded-xl transition-all duration-300 hover:scale-105 active:scale-95"
                        >
                          {copiedId === `pub-${tunnel.id}` ? (
                            <><Check size={14} /> Kopiert</>
                          ) : (
                            <><Copy size={14} /> Kopieren</>
                          )}
                        </button>
                      </div>
                      <pre className="bg-gray-950 border border-gray-800 rounded-xl p-3 text-xs overflow-x-auto text-gray-400">
                        {tunnel.public_key}
                      </pre>
                    </div>
                  </details>
                </div>
              </div>
            </div>
          ))}

          {tunnels.length === 0 && !showAddForm && (
            <div className="text-center py-12 text-gray-600 animate-fade-in">
              <Terminal size={48} className="mx-auto mb-4 opacity-40" />
              <p className="font-medium text-white">Noch keine Tunnels erstellt</p>
              <p className="text-sm">Klicke auf "Neuer Tunnel" um zu starten</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}