// App shell: shows the screen that matches the sign-in state held by the engine.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { TokenInfo } from '@jayx/core';
import { session } from './src/wallet';
import { BuildCheck } from './src/screens/BuildCheck';
import { Home } from './src/screens/Home';
import { Paste } from './src/screens/Paste';
import { Receive } from './src/screens/Receive';
import { Recover } from './src/screens/Recover';
import { Send } from './src/screens/Send';
import { Settings } from './src/screens/Settings';
import { TestFunds } from './src/screens/TestFunds';
import { Welcome } from './src/screens/Welcome';
import { Progress, Screen, Title } from './src/ui';
import { setPageHead } from './src/pageHead';

// The page's title, icon and colours, before the first screen is drawn.
setPageHead();

export default function App() {
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const [showBuildCheck, setShowBuildCheck] = useState(false);
  const [showSend, setShowSend] = useState(false);
  const [showReceive, setShowReceive] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showFunds, setShowFunds] = useState(false);
  const [showPaste, setShowPaste] = useState(false);
  const [showRecover, setShowRecover] = useState(false);
  // A pasted transaction that is a plain payment is reviewed by Send, like any other payment.
  const [pastedPayment, setPastedPayment] = useState<{ to: string; token: TokenInfo; units: bigint } | null>(null);

  useEffect(() => { void session.start(); }, []);
  // A recovery ends with the wallet open. Its screen must not come back after a later sign-out.
  useEffect(() => { if (state.status === 'signed-in') setShowRecover(false); }, [state.status]);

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
    if (pastedPayment) return <Send wallet={state.wallet} pasted={pastedPayment} onClose={() => setPastedPayment(null)} />;
    if (showPaste) {
      return (
        <Paste
          wallet={state.wallet} onClose={() => setShowPaste(false)}
          onPayment={(payment) => { setShowPaste(false); setPastedPayment(payment); }}
        />
      );
    }
    if (showSend) return <Send wallet={state.wallet} onClose={() => setShowSend(false)} />;
    if (showReceive) return <Receive wallet={state.wallet} onClose={() => setShowReceive(false)} />;
    if (showSettings) return <Settings wallet={state.wallet} onClose={() => setShowSettings(false)} />;
    if (showFunds) return <TestFunds wallet={state.wallet} onClose={() => setShowFunds(false)} />;
    return (
      <Home
        state={state} wallet={state.wallet}
        onSend={() => setShowSend(true)} onReceive={() => setShowReceive(true)} onPaste={() => setShowPaste(true)}
        onFunds={() => setShowFunds(true)} onSettings={() => setShowSettings(true)}
      />
    );
  }
  if (showRecover) return <Recover onClose={() => setShowRecover(false)} />;
  return <Welcome state={state} onBuildCheck={() => setShowBuildCheck(true)} onRecover={() => setShowRecover(true)} />;
}
