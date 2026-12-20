// App shell: shows the screen that matches the sign-in state held by the engine.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { session } from './src/wallet';
import { BuildCheck } from './src/screens/BuildCheck';
import { Home } from './src/screens/Home';
import { Receive } from './src/screens/Receive';
import { Send } from './src/screens/Send';
import { Welcome } from './src/screens/Welcome';
import { Progress, Screen, Title } from './src/ui';

export default function App() {
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const [showBuildCheck, setShowBuildCheck] = useState(false);
  const [showSend, setShowSend] = useState(false);
  const [showReceive, setShowReceive] = useState(false);

  useEffect(() => { void session.start(); }, []);

  if (showBuildCheck) return <BuildCheck onClose={() => setShowBuildCheck(false)} />;
  if (state.status === 'starting') {
    return (
      <Screen>
        <Title>Opening</Title>
        <Progress>Looking for a wallet on this browser.</Progress>
      </Screen>
    );
  }
  if (state.status === 'signed-in' && state.wallet) {
    if (showSend) return <Send wallet={state.wallet} onClose={() => setShowSend(false)} />;
    if (showReceive) return <Receive wallet={state.wallet} onClose={() => setShowReceive(false)} />;
    return <Home state={state} wallet={state.wallet} onSend={() => setShowSend(true)} onReceive={() => setShowReceive(true)} />;
  }
  return <Welcome state={state} onBuildCheck={() => setShowBuildCheck(true)} />;
}
