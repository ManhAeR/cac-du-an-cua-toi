import { AppShell } from './components/AppShell';
import { HelpView } from './components/HelpView';
import { HistoryView } from './components/HistoryView';
import { IncomingModal } from './components/IncomingModal';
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

  return (
    <>
      <AppShell footer={<TransferBar />}>
        {activeTab === 'send' && <SendView />}
        {activeTab === 'history' && <HistoryView />}
        {activeTab === 'trusted' && <TrustedPeersView />}
        {activeTab === 'settings' && <SettingsView />}
        {activeTab === 'help' && <HelpView />}
      </AppShell>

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
  return (
    <AppStoreProvider>
      <MmLANDropWorkspace />
    </AppStoreProvider>
  );
}
