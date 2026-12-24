// App shell: shows the screen that matches the sign-in state held by the engine.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Linking } from 'react-native';
import type { TokenInfo } from '@jayx/core';
import { session } from './src/wallet';
import { siteWindow } from './src/adapters/siteWindow';
// Loaded for what it does: every wallet that opens here joins this browser's list of wallets.
import './src/knownWallets';
import { useBackCloses } from './src/back';
import { FRAMED } from './src/framed';
import { About } from './src/screens/About';
import { BuildCheck } from './src/screens/BuildCheck';
import { Home } from './src/screens/Home';
import { Privacy, Terms } from './src/screens/Legal';
import { Paste } from './src/screens/Paste';
import { Receive } from './src/screens/Receive';
import { Contacts } from './src/screens/Contacts';
import { Hub } from './src/screens/Hub';
import { Network } from './src/screens/Network';
import { networkScreen, useNetworkScreenOpen } from './src/networkScreen';
import type { HubGroupId } from './src/hubList';
import { CAME_BACK, keepScreens } from './src/openScreen';
import { Recover } from './src/screens/Recover';
import { Send } from './src/screens/Send';
import { Settings } from './src/screens/Settings';
import { SiteRequest } from './src/screens/SiteRequest';
import { TestFunds } from './src/screens/TestFunds';
import { Tokens } from './src/screens/Tokens';
import { Wallets } from './src/screens/Wallets';
import { Welcome } from './src/screens/Welcome';
import { Body, Button, Card, Progress, Screen, Title } from './src/ui';
import { setPageHead } from './src/pageHead';

// The page's title, icon and colours, before the first screen is drawn.
setPageHead();
// A reload comes back to the screen that was open. This one is opened through a store of its own.
if (CAME_BACK.over === 'network' && networkScreen.offered) networkScreen.open();

export default function App() {
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  // The screens start as they were when the page was loaded again: see openScreen. Flows start closed.
  const back = CAME_BACK.under;
  const [showAbout, setShowAbout] = useState(CAME_BACK.over === 'about');
  const [showBuildCheck, setShowBuildCheck] = useState(false);
  const [showTerms, setShowTerms] = useState(CAME_BACK.over === 'terms');
  const [showPrivacy, setShowPrivacy] = useState(CAME_BACK.over === 'privacy');
  const showNetwork = useNetworkScreenOpen();
  const [showWallets, setShowWallets] = useState(back?.screen === 'wallets');
  const [showSend, setShowSend] = useState(false);
  const [showReceive, setShowReceive] = useState(back?.screen === 'receive');
  const [showSettings, setShowSettings] = useState(back?.screen === 'security');
  const [showPostQuantum, setShowPostQuantum] = useState(back?.screen === 'post-quantum');
  const [showFunds, setShowFunds] = useState(back?.screen === 'funds');
  const [showContacts, setShowContacts] = useState(back?.screen === 'contacts');
  // The DeFi Hub, open at one kind of project. Null: closed.
  const [hubGroup, setHubGroup] = useState<HubGroupId | null>(back?.screen === 'hub' ? back.group : null);
  const [showTokens, setShowTokens] = useState(back?.screen === 'tokens');
  const [showPaste, setShowPaste] = useState(false);
  const [showRecover, setShowRecover] = useState(false);
  // A pasted transaction that is a plain payment is reviewed by Send, like any other payment.
  const [pastedPayment, setPastedPayment] = useState<{ to: string; token: TokenInfo; units: bigint } | null>(null);

  useEffect(() => { if (!FRAMED) void session.start(); }, []);
  // A recovery ends with the wallet open. Its screen must not come back after a later sign-out.
  useEffect(() => { if (state.status === 'signed-in') setShowRecover(false); }, [state.status]);
  // The screens of an open wallet go with it: when it is closed, and when another takes its place.
  const openWallet = state.status === 'signed-in' && state.wallet ? state.wallet.address : null;
  const starting = state.status === 'starting';
  // The wallet screen a reload brought back waits here until it is known which wallet opens, if any.
  const waiting = useRef(back);
  useEffect(() => {
    if (starting) return;
    const cameBack = waiting.current;
    waiting.current = null;
    // The same wallet opened again: its screen stays. Another wallet or none: it goes, like any other.
    if (cameBack !== null && cameBack.wallet === openWallet) return;
    setShowWallets(false);
    setShowSend(false); setShowReceive(false); setShowSettings(false); setShowPostQuantum(false); setShowFunds(false); setShowContacts(false); setHubGroup(null); setShowTokens(false); setShowPaste(false); setPastedPayment(null);
  }, [openWallet, starting]);

  // What is open is kept for this tab. Send and Paste are flows: under them nothing is kept, so a reload starts clean.
  const over = showTerms ? 'terms' : showPrivacy ? 'privacy' : showNetwork ? 'network' : showAbout ? 'about' : null;
  const inFlow = showSend || showPaste || pastedPayment !== null;
  const under = openWallet === null || inFlow ? null
    : showWallets ? 'wallets' : showReceive ? 'receive' : showSettings ? 'security' : showPostQuantum ? 'post-quantum'
      : showFunds ? 'funds' : showContacts ? 'contacts' : hubGroup !== null ? 'hub' : showTokens ? 'tokens' : null;
  useEffect(() => {
    // While the wallet is still being looked for, what came back must not be overwritten.
    if (starting) return;
    keepScreens({ over, under: under !== null && openWallet !== null ? { wallet: openWallet, screen: under, group: under === 'hub' ? hubGroup : null } : null });
  }, [starting, over, under, hubGroup, openWallet]);

  // Each full screen is one step for the browser's Back button, which closes the top one.
  // The order matters once: after a reload two screens can open in the same moment, and the one
  // named later here lies on top. So the screens of a wallet come first and those that lie over them last.
  useBackCloses(showWallets, () => setShowWallets(false));
  useBackCloses(showSend, () => setShowSend(false));
  useBackCloses(showReceive, () => setShowReceive(false));
  useBackCloses(showSettings, () => setShowSettings(false));
  useBackCloses(showPostQuantum, () => setShowPostQuantum(false));
  useBackCloses(showFunds, () => setShowFunds(false));
  useBackCloses(showContacts, () => setShowContacts(false));
  useBackCloses(hubGroup !== null, () => setHubGroup(null));
  useBackCloses(showTokens, () => setShowTokens(false));
  useBackCloses(showPaste, () => setShowPaste(false));
  useBackCloses(pastedPayment !== null, () => setPastedPayment(null));
  useBackCloses(showRecover, () => setShowRecover(false));
  useBackCloses(showAbout, () => setShowAbout(false));
  useBackCloses(showNetwork, networkScreen.close);
  useBackCloses(showBuildCheck, () => setShowBuildCheck(false));
  useBackCloses(showPrivacy, () => setShowPrivacy(false));
  useBackCloses(showTerms, () => setShowTerms(false));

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
  // The network settings too: they must be in reach when the network cannot be, wallet or no wallet.
  if (showNetwork) return <Network onClose={networkScreen.close} />;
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
    if (showWallets) return <Wallets state={state} wallet={state.wallet} onClose={() => setShowWallets(false)} />;
    if (showSend) return <Send wallet={state.wallet} onClose={() => setShowSend(false)} />;
    if (showReceive) return <Receive wallet={state.wallet} onClose={() => setShowReceive(false)} />;
    if (showSettings) return <Settings wallet={state.wallet} onClose={() => setShowSettings(false)} />;
    // The post-quantum key is a part of Security that the wallet panel opens by itself.
    if (showPostQuantum) return <Settings wallet={state.wallet} only="post-quantum" onClose={() => setShowPostQuantum(false)} />;
    if (showFunds) return <TestFunds wallet={state.wallet} onClose={() => setShowFunds(false)} />;
    if (showContacts) return <Contacts onClose={() => setShowContacts(false)} />;
    if (hubGroup !== null) return <Hub group={hubGroup} onGroup={setHubGroup} onClose={() => setHubGroup(null)} />;
    if (showTokens) return <Tokens wallet={state.wallet} onClose={() => setShowTokens(false)} />;
    return (
      <Home
        // A wallet's first screen starts afresh for each wallet: nothing of one may linger under another.
        key={state.wallet.address}
        state={state} wallet={state.wallet} onWallets={() => setShowWallets(true)}
        onSend={() => setShowSend(true)} onReceive={() => setShowReceive(true)} onPaste={() => setShowPaste(true)}
        onFunds={() => setShowFunds(true)} onContacts={() => setShowContacts(true)} onHub={setHubGroup} onTokens={() => setShowTokens(true)} onSettings={() => setShowSettings(true)} onPostQuantum={() => setShowPostQuantum(true)} onAbout={() => setShowAbout(true)}
        onTerms={() => setShowTerms(true)} onPrivacy={() => setShowPrivacy(true)}
      />
    );
  }
  if (showRecover) return <Recover onClose={() => setShowRecover(false)} />;
  return <Welcome state={state} onAbout={() => setShowAbout(true)} onRecover={() => setShowRecover(true)} onTerms={() => setShowTerms(true)} onPrivacy={() => setShowPrivacy(true)} />;
}
