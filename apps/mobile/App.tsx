// App shell: shows the screen that matches the sign-in state held by the engine.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { session } from './src/wallet';
import { BuildCheck } from './src/screens/BuildCheck';
import { Home } from './src/screens/Home';
import { Welcome } from './src/screens/Welcome';
import { Progress, Screen, Title } from './src/ui';

export default function App() {
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const [showBuildCheck, setShowBuildCheck] = useState(false);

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
  if (state.status === 'signed-in' && state.wallet) return <Home state={state} wallet={state.wallet} />;
  return <Welcome state={state} onBuildCheck={() => setShowBuildCheck(true)} />;
}
