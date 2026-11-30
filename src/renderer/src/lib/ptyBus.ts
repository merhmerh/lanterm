// Single IPC listener fan-out: one handler per pane instead of one IPC listener per pane.

type DataHandler = (chunk: string) => void;
type ExitHandler = (code: number) => void;

const dataHandlers = new Map<string, DataHandler>();
const exitHandlers = new Map<string, ExitHandler>();

window.myterm.pty.onData((paneId, chunk) => dataHandlers.get(paneId)?.(chunk));
window.myterm.pty.onExit((paneId, code) => exitHandlers.get(paneId)?.(code));

export function subscribe(paneId: string, onData: DataHandler, onExit: ExitHandler): () => void {
  dataHandlers.set(paneId, onData);
  exitHandlers.set(paneId, onExit);
  return () => {
    if (dataHandlers.get(paneId) === onData) dataHandlers.delete(paneId);
    if (exitHandlers.get(paneId) === onExit) exitHandlers.delete(paneId);
  };
}
