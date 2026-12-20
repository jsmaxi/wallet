// App shell: shows the screen that matches the sign-in state held by the engine.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { session } from './src/wallet';
import { BuildCheck } from './src/screens/BuildCheck';
import { Home } from './src/screens/Home';
import { PaymentCheck } from './src/screens/PaymentCheck';
import { Welcome } from './src/screens/Welcome';
import { Progress, Screen, Title } from './src/ui';

export default function App() {
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const [showBuildCheck, setShowBuildCheck] = useState(false);
  const [showPaymentCheck, setShowPaymentCheck] = useState(false);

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
    if (showPaymentCheck) return <PaymentCheck wallet={state.wallet} onClose={() => setShowPaymentCheck(false)} />;
    return <Home state={state} wallet={state.wallet} onPaymentCheck={() => setShowPaymentCheck(true)} />;
  }
  return <Welcome state={state} onBuildCheck={() => setShowBuildCheck(true)} />;
}
