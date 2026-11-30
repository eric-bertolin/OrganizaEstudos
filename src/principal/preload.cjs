// Única ligação entre a tela e o programa. A tela não tem acesso a arquivos,
// à internet nem ao acesso do Google: só pode pedir as operações desta lista.

const { contextBridge, ipcRenderer } = require('electron');

const OPERACOES = new Set([
  'ler', 'salvar', 'estado', 'abrirPasta',
  'listarBackups', 'criarBackup', 'restaurarBackup',
  'exportar', 'escolherImportacao', 'confirmarImportacao',
  'configurarLogin', 'conectar', 'cancelarConexao', 'confirmarConexao', 'sair', 'usarLocal',
  'sincronizar', 'resolverConflito', 'limparAvisos',
]);

contextBridge.exposeInMainWorld('organizaEstudos', {
  chamar(operacao, ...argumentos) {
    if (!OPERACOES.has(operacao)) return Promise.reject(new Error('Operação desconhecida.'));
    return ipcRenderer.invoke(operacao, ...argumentos);
  },
  aoMudar(funcao) {
    ipcRenderer.on('mudou', () => funcao());
  },
});
