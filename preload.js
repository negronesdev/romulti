const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  select: i => ipcRenderer.send('select', i),
  reload: i => ipcRenderer.send('reload', i),
  reloadAll: () => ipcRenderer.send('reloadAll'),
  rename: (i, name) => ipcRenderer.send('rename', { i, name }),
  toggle: key => ipcRenderer.send('toggle', key),
  fps: () => ipcRenderer.send('fps'),
  live: i => ipcRenderer.send('live', i),
  votar: i => ipcRenderer.send('votar', i),
  votoIgnorar: i => ipcRenderer.send('votoIgnorar', i),
  reentrar: i => ipcRenderer.send('reentrar', i),
  reentrarAuto: () => ipcRenderer.send('reentrarAuto'),
  pastaDados: () => ipcRenderer.send('pastaDados'),
  doacao: () => ipcRenderer.send('doacao:abrir'),
  copiar: t => ipcRenderer.send('copiar', t),
  atualizar: () => ipcRenderer.send('atualizar'),
  onState: fn => ipcRenderer.on('state', (_e, s) => fn(s)),
  painelAbrir: () => ipcRenderer.send('painel:abrir'),
  painelFiltro: p => ipcRenderer.send('painel:filtro', p),
  painelIr: i => ipcRenderer.send('painel:ir', i),
  onPainel: fn => ipcRenderer.on('painel', (_e, d) => fn(d)),
  radarAbrir: () => ipcRenderer.send('radar:abrir'),
  radarOpcoes: o => ipcRenderer.send('radar:opcoes', o),
  radarAgora: () => ipcRenderer.send('radar:agora'),
  radarItem: id => ipcRenderer.send('radar:item', id),
  onRadar: fn => ipcRenderer.on('radar', (_e, d) => fn(d))
});
