import React, { useState, useEffect } from 'react';
import { Plus, Trash2, Play, Square, Terminal, Copy, Check, Download, LogOut, Key } from 'lucide-react';

const API_URL = 'http://localhost:8000/api';

export default function SSHTunnelManager() {
  const [token, setToken] = useState(localStorage.getItem('token'));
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
      setToken(null);
      localStorage.removeItem('token');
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
      localStorage.setItem('token', data.access_token);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const logout = () => {
    setToken(null);
    localStorage.removeItem('token');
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

  const getConnectionCommand = async (tunnel) => {
    try {
      const info = await apiCall(`/tunnels/${tunnel.id}/connection-info`);
      return info.autossh_command;
    } catch (err) {
      return `# Error loading connection info: ${err.message}`;
    }
  };

  if (!token) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-center p-6">
        <div className="bg-slate-800 rounded-lg border border-slate-700 p-8 w-full max-w-md">
          <h1 className="text-3xl font-bold mb-6 text-center bg-gradient-to-r from-blue-400 to-cyan-400 bg-clip-text text-transparent">
            SSH Tunnel Manager
          </h1>
          
          {error && (
            <div className="mb-4 p-3 bg-red-600/20 border border-red-600 rounded text-red-400 text-sm">
              {error}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-2">Username</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && login(e)}
                className="w-full bg-slate-700 border border-slate-600 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="admin"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-2">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && login(e)}
                className="w-full bg-slate-700 border border-slate-600 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="••••••••"
              />
            </div>
            <button
              onClick={login}
              disabled={loading}
              className="w-full bg-blue-600 hover:bg-blue-700 px-4 py-2 rounded transition-colors disabled:opacity-50"
            >
              {loading ? 'Loading...' : 'Login'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white p-6">
      <div className="max-w-7xl mx-auto">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="text-4xl font-bold mb-2 bg-gradient-to-r from-blue-400 to-cyan-400 bg-clip-text text-transparent">
              SSH Tunnel Manager
            </h1>
            <p className="text-slate-400">Self-hosted Reverse SSH Tunnels mit Auto-Deploy</p>
          </div>
          <button
            onClick={logout}
            className="flex items-center gap-2 bg-slate-700 hover:bg-slate-600 px-4 py-2 rounded-lg transition-colors"
          >
            <LogOut size={20} />
            Logout
          </button>
        </div>

        {error && (
          <div className="mb-6 p-3 bg-red-600/20 border border-red-600 rounded text-red-400 text-sm">
            {error}
          </div>
        )}

        <button
          onClick={() => setShowAddForm(!showAddForm)}
          className="mb-6 flex items-center gap-2 bg-blue-600 hover:bg-blue-700 px-4 py-2 rounded-lg transition-colors"
        >
          <Plus size={20} />
          Neuer Tunnel
        </button>

        {showAddForm && (
          <div className="bg-slate-800 rounded-lg p-6 mb-6 border border-slate-700">
            <h2 className="text-xl font-semibold mb-4">Tunnel erstellen</h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-2">Name</label>
                <input
                  type="text"
                  value={newTunnel.name}
                  onChange={(e) => setNewTunnel({ ...newTunnel, name: e.target.value })}
                  className="w-full bg-slate-700 border border-slate-600 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="z.B. Web Service"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Exposed Port</label>
                <input
                  type="number"
                  value={newTunnel.exposed_port}
                  onChange={(e) => setNewTunnel({ ...newTunnel, exposed_port: e.target.value })}
                  className="w-full bg-slate-700 border border-slate-600 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="z.B. 8080"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">Beschreibung (optional)</label>
                <input
                  type="text"
                  value={newTunnel.description}
                  onChange={(e) => setNewTunnel({ ...newTunnel, description: e.target.value })}
                  className="w-full bg-slate-700 border border-slate-600 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="Beschreibung des Services"
                />
              </div>
              <div className="flex gap-3">
                <button
                  onClick={createTunnel}
                  disabled={loading}
                  className="bg-green-600 hover:bg-green-700 px-4 py-2 rounded transition-colors disabled:opacity-50"
                >
                  {loading ? 'Erstelle...' : 'Erstellen'}
                </button>
                <button
                  onClick={() => setShowAddForm(false)}
                  className="bg-slate-600 hover:bg-slate-700 px-4 py-2 rounded transition-colors"
                >
                  Abbrechen
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="grid gap-6">
          {tunnels.map((tunnel) => (
            <div key={tunnel.id} className="bg-slate-800 rounded-lg border border-slate-700 overflow-hidden">
              <div className="p-6">
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <h3 className="text-xl font-semibold mb-1">{tunnel.name}</h3>
                    {tunnel.description && (
                      <p className="text-slate-400 text-sm">{tunnel.description}</p>
                    )}
                    <p className="text-slate-500 text-xs font-mono mt-1">{tunnel.id}</p>
                    <div className="flex items-center gap-2 mt-2">
                      <span className={`px-2 py-1 rounded text-xs font-medium ${
                        tunnel.status === 'running' 
                          ? 'bg-green-600/20 text-green-400' 
                          : 'bg-slate-600/20 text-slate-400'
                      }`}>
                        {tunnel.status === 'running' ? 'Running' : 'Stopped'}
                      </span>
                      <span className="px-2 py-1 rounded text-xs font-medium bg-cyan-600/20 text-cyan-400 flex items-center gap-1">
                        <Key size={12} /> ED25519
                      </span>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => downloadFile(`tunnel-${tunnel.id}-key`, tunnel.private_key)}
                      className="p-2 bg-cyan-600 hover:bg-cyan-700 rounded transition-colors"
                      title="Private Key downloaden"
                    >
                      <Download size={20} />
                    </button>
                    <button
                      onClick={() => toggleTunnel(tunnel)}
                      disabled={loading}
                      className={`p-2 rounded transition-colors disabled:opacity-50 ${
                        tunnel.status === 'running'
                          ? 'bg-red-600 hover:bg-red-700'
                          : 'bg-green-600 hover:bg-green-700'
                      }`}
                    >
                      {tunnel.status === 'running' ? <Square size={20} /> : <Play size={20} />}
                    </button>
                    <button
                      onClick={() => deleteTunnel(tunnel.id)}
                      className="p-2 bg-red-600 hover:bg-red-700 rounded transition-colors"
                    >
                      <Trash2 size={20} />
                    </button>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-4 mb-4">
                  <div className="bg-slate-700/50 rounded p-3">
                    <div className="text-xs text-slate-400 mb-1">SSH Port</div>
                    <div className="font-mono text-lg">{tunnel.ssh_port}</div>
                  </div>
                  <div className="bg-slate-700/50 rounded p-3">
                    <div className="text-xs text-slate-400 mb-1">Exposed Port</div>
                    <div className="font-mono text-lg">{tunnel.exposed_port}</div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <div className="text-sm text-slate-400">SSH Command</div>
                      <button
                        onClick={async () => {
                          const info = await apiCall(`/tunnels/${tunnel.id}/connection-info`);
                          copyToClipboard(info.ssh_command, `ssh-${tunnel.id}`);
                        }}
                        className="text-xs flex items-center gap-1 text-blue-400 hover:text-blue-300"
                      >
                        {copiedId === `ssh-${tunnel.id}` ? (
                          <><Check size={14} /> Kopiert</>
                        ) : (
                          <><Copy size={14} /> Kopieren</>
                        )}
                      </button>
                    </div>
                    <div className="bg-slate-700 rounded p-3 font-mono text-xs overflow-x-auto">
                      ssh -M 0 -N -R {tunnel.exposed_port}:localhost:YOUR_LOCAL_PORT -i ./tunnel-{tunnel.id}-key -l tunnel -J SERVER_IP:{tunnel.ssh_port}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <div className="text-sm text-slate-400">AutoSSH Command (empfohlen)</div>
                      <button
                        onClick={async () => {
                          const info = await apiCall(`/tunnels/${tunnel.id}/connection-info`);
                          copyToClipboard(info.autossh_command, `autossh-${tunnel.id}`);
                        }}
                        className="text-xs flex items-center gap-1 text-blue-400 hover:text-blue-300"
                      >
                        {copiedId === `autossh-${tunnel.id}` ? (
                          <><Check size={14} /> Kopiert</>
                        ) : (
                          <><Copy size={14} /> Kopieren</>
                        )}
                      </button>
                    </div>
                    <div className="bg-slate-700 rounded p-3 font-mono text-xs overflow-x-auto">
                      autossh -M 0 -o "ServerAliveInterval 30" -o "ServerAliveCountMax 3" -N -R {tunnel.exposed_port}:localhost:YOUR_LOCAL_PORT -i ./tunnel-{tunnel.id}-key -l tunnel -J SERVER_IP:{tunnel.ssh_port}
                    </div>
                  </div>

                  <details className="bg-slate-700/30 rounded">
                    <summary className="cursor-pointer p-3 hover:bg-slate-700/50 rounded flex items-center gap-2">
                      <Key size={16} />
                      <span className="text-sm">Public Key</span>
                    </summary>
                    <div className="p-3 pt-0">
                      <div className="flex justify-end mb-2">
                        <button
                          onClick={() => copyToClipboard(tunnel.public_key, `pub-${tunnel.id}`)}
                          className="text-xs flex items-center gap-1 text-blue-400 hover:text-blue-300"
                        >
                          {copiedId === `pub-${tunnel.id}` ? (
                            <><Check size={14} /> Kopiert</>
                          ) : (
                            <><Copy size={14} /> Kopieren</>
                          )}
                        </button>
                      </div>
                      <pre className="bg-slate-900 rounded p-3 text-xs overflow-x-auto">
                        {tunnel.public_key}
                      </pre>
                    </div>
                  </details>
                </div>
              </div>
            </div>
          ))}

          {tunnels.length === 0 && !showAddForm && (
            <div className="text-center py-12 text-slate-400">
              <Terminal size={48} className="mx-auto mb-4 opacity-50" />
              <p>Noch keine Tunnels erstellt</p>
              <p className="text-sm">Klicke auf "Neuer Tunnel" um zu starten</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}