import { AppShell } from './components/AppShell';
import { ChatView } from './components/ChatView';
import { CommandPalette } from './components/CommandPalette';
import { HelpView } from './components/HelpView';
import { HistoryView } from './components/HistoryView';
import { IncomingModal } from './components/IncomingModal';
import { MiniDropView } from './components/MiniDropView';
import { SendView } from './components/SendView';
import { SettingsView } from './components/SettingsView';
import { TransferBar } from './components/TransferBar';
import { TrustedPeersView } from './components/TrustedPeersView';
import { AppStoreProvider, useAppStore } from './store/appStore';

function MmLANDropWorkspace() {
  const {
    activeTab,
    incomingQueue,
    keyMismatchAlert,
    respondIncoming,
    dismissKeyMismatch,
  } = useAppStore();

  const currentPrompt = incomingQueue[0] ?? null;

  if (typeof window !== 'undefined' && window.location.hash === '#mini') {
    return <MiniDropView />;
  }

  return (
    <>
      <AppShell footer={<TransferBar />}>
        {activeTab === 'send' && <SendView />}
        {activeTab === 'chat' && <ChatView />}
        {activeTab === 'history' && <HistoryView />}
        {activeTab === 'trusted' && <TrustedPeersView />}
        {activeTab === 'settings' && <SettingsView />}
        {activeTab === 'help' && <HelpView />}
      </AppShell>

      <CommandPalette />

      <IncomingModal
        prompt={currentPrompt}
        keyMismatch={keyMismatchAlert}
        onRespond={respondIncoming}
        onDismissKeyMismatch={dismissKeyMismatch}
      />
    </>
  );
}

export function App() {
  const isMini = typeof window !== 'undefined' && window.location.hash === '#mini';
  return (
    <AppStoreProvider isMini={isMini}>
      <MmLANDropWorkspace />
    </AppStoreProvider>
  );
}
