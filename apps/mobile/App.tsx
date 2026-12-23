// App shell: shows the screen that matches the sign-in state held by the engine.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Linking } from 'react-native';
import type { TokenInfo } from '@jayx/core';
import { session } from './src/wallet';
import { siteWindow } from './src/adapters/siteWindow';
import { useBackCloses } from './src/back';
import { FRAMED } from './src/framed';
import { About } from './src/screens/About';
import { BuildCheck } from './src/screens/BuildCheck';
import { Home } from './src/screens/Home';
import { Privacy, Terms } from './src/screens/Legal';
import { Paste } from './src/screens/Paste';
import { Receive } from './src/screens/Receive';
import { Contacts } from './src/screens/Contacts';
import { Recover } from './src/screens/Recover';
import { Send } from './src/screens/Send';
import { Settings } from './src/screens/Settings';
import { SiteRequest } from './src/screens/SiteRequest';
import { TestFunds } from './src/screens/TestFunds';
import { Tokens } from './src/screens/Tokens';
import { Welcome } from './src/screens/Welcome';
import { Body, Button, Card, Progress, Screen, Title } from './src/ui';
import { setPageHead } from './src/pageHead';

// The page's title, icon and colours, before the first screen is drawn.
setPageHead();

export default function App() {
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const [showAbout, setShowAbout] = useState(false);
  const [showBuildCheck, setShowBuildCheck] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showSend, setShowSend] = useState(false);
  const [showReceive, setShowReceive] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showFunds, setShowFunds] = useState(false);
  const [showContacts, setShowContacts] = useState(false);
  const [showTokens, setShowTokens] = useState(false);
  const [showPaste, setShowPaste] = useState(false);
  const [showRecover, setShowRecover] = useState(false);
  // A pasted transaction that is a plain payment is reviewed by Send, like any other payment.
  const [pastedPayment, setPastedPayment] = useState<{ to: string; token: TokenInfo; units: bigint } | null>(null);

  useEffect(() => { if (!FRAMED) void session.start(); }, []);
  // A recovery ends with the wallet open. Its screen must not come back after a later sign-out.
  useEffect(() => { if (state.status === 'signed-in') setShowRecover(false); }, [state.status]);
  // The screens of an open wallet go with it.
  const signedIn = state.status === 'signed-in';
  useEffect(() => {
    if (signedIn) return;
    setShowSend(false); setShowReceive(false); setShowSettings(false); setShowFunds(false); setShowContacts(false); setShowTokens(false); setShowPaste(false); setPastedPayment(null);
  }, [signedIn]);

  // Each full screen is one step for the browser's Back button, which closes the top one.
  useBackCloses(showAbout, () => setShowAbout(false));
  useBackCloses(showBuildCheck, () => setShowBuildCheck(false));
  useBackCloses(showTerms, () => setShowTerms(false));
  useBackCloses(showPrivacy, () => setShowPrivacy(false));
  useBackCloses(showSend, () => setShowSend(false));
  useBackCloses(showReceive, () => setShowReceive(false));
  useBackCloses(showSettings, () => setShowSettings(false));
  useBackCloses(showFunds, () => setShowFunds(false));
  useBackCloses(showContacts, () => setShowContacts(false));
  useBackCloses(showTokens, () => setShowTokens(false));
  useBackCloses(showPaste, () => setShowPaste(false));
  useBackCloses(pastedPayment !== null, () => setPastedPayment(null));
  useBackCloses(showRecover, () => setShowRecover(false));

  // Inside another site's page the wallet shows nothing of itself and does nothing.
  if (FRAMED) {
    return (
      <Screen>
        <Title>Open the wallet in its own tab</Title>
        <Card>
          <Body>This page is being shown inside another page. A wallet must not run there: the page around it could cover its buttons or guide what you press.</Body>
          <Button label="Open the wallet in a new tab" kind="primary" onPress={() => void Linking.openURL(String((globalThis as any).location.origin))} />
        </Card>
      </Screen>
    );
  }
  // About, the terms and the privacy policy lie over whatever was open, signed in or not. The build check lies over About.
  if (showTerms) return <Terms onClose={() => setShowTerms(false)} />;
  if (showPrivacy) return <Privacy onClose={() => setShowPrivacy(false)} />;
  if (showBuildCheck) return <BuildCheck onClose={() => setShowBuildCheck(false)} />;
  if (showAbout) return <About onClose={() => setShowAbout(false)} onBuildCheck={() => setShowBuildCheck(true)} />;
  if (state.status === 'starting') {
    return (
      <Screen>
        <Title>Opening</Title>
        <Progress>Looking for a wallet on this browser.</Progress>
      </Screen>
    );
  }
  // A window that a site opened shows that site's one request and nothing else of the wallet.
  if (siteWindow) {
    return (
      <SiteRequest
        ask={siteWindow}
        wallet={state.status === 'signed-in' && state.wallet ? state.wallet : null}
        signIn={(asking) => (showRecover
          ? <Recover onClose={() => setShowRecover(false)} />
          : <Welcome state={state} onAbout={() => setShowAbout(true)} onRecover={() => setShowRecover(true)} onTerms={() => setShowTerms(true)} onPrivacy={() => setShowPrivacy(true)} asking={asking} />)}
      />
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
    if (showContacts) return <Contacts onClose={() => setShowContacts(false)} />;
    if (showTokens) return <Tokens wallet={state.wallet} onClose={() => setShowTokens(false)} />;
    return (
      <Home
        state={state} wallet={state.wallet}
        onSend={() => setShowSend(true)} onReceive={() => setShowReceive(true)} onPaste={() => setShowPaste(true)}
        onFunds={() => setShowFunds(true)} onContacts={() => setShowContacts(true)} onTokens={() => setShowTokens(true)} onSettings={() => setShowSettings(true)} onAbout={() => setShowAbout(true)}
        onTerms={() => setShowTerms(true)} onPrivacy={() => setShowPrivacy(true)}
      />
    );
  }
  if (showRecover) return <Recover onClose={() => setShowRecover(false)} />;
  return <Welcome state={state} onAbout={() => setShowAbout(true)} onRecover={() => setShowRecover(true)} onTerms={() => setShowTerms(true)} onPrivacy={() => setShowPrivacy(true)} />;
}
