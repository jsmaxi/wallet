// The terms and the privacy policy, each as one short page. This is a test wallet built for a
// hackathon: the pages say that, say what is true of this build today, and say that fuller texts
// will follow. Nothing is signed or sent here.
import { Body, Button, Card, Heading, Hint, Screen, Title } from '../ui';

export function Terms({ onClose }: { onClose: () => void }) {
  return (
    <Screen foot={<Button label="Back" kind="quiet" onPress={onClose} />}>
      <Title>Terms</Title>
      <Body>JAYX Wallet is a test wallet, built for a hackathon. It works on the Stellar test network only.</Body>

      <Card>
        <Heading>What you agree to</Heading>
        <Hint>Funds on the test network have no real value. Do not send real funds to an address shown here.</Hint>
        <Hint>This build is not audited. You use it at your own risk.</Hint>
        <Hint>It comes as it is. It can change, stop working or lose its test funds at any time, for example when the test network is started again.</Hint>
        <Hint>It is not associated with the Stellar Development Foundation (SDF).</Hint>
      </Card>

      <Card>
        <Heading>More information soon</Heading>
        <Hint>Fuller terms will follow if the project goes on after the hackathon. Until then, this page is all there is.</Hint>
      </Card>
    </Screen>
  );
}

export function Privacy({ onClose }: { onClose: () => void }) {
  return (
    <Screen foot={<Button label="Back" kind="quiet" onPress={onClose} />}>
      <Title>Privacy Policy</Title>
      <Body>JAYX Wallet is a test wallet, built for a hackathon. It works on the Stellar test network only.</Body>

      <Card>
        <Heading>What is asked of you</Heading>
        <Hint>No account, no name and no email address. This build carries no analytics and no advertising.</Hint>
      </Card>

      <Card>
        <Heading>What stays on your device</Heading>
        <Hint>Your passkey stays with your device or its password manager. The wallet never sees it.</Hint>
        <Hint>This browser keeps the wallet's name and picture, your contacts, your token list and your display settings. Clearing the site's data removes them.</Hint>
      </Card>

      <Card>
        <Heading>What leaves your device</Heading>
        <Hint>To work, the wallet asks the Stellar test network and a few public services for data, and hands each transaction you confirm to a service that pays its network fee. Like any web server, they can see your internet address and what was asked.</Hint>
        <Hint>Everything a wallet does on the network is public and stays public, on the test network too.</Hint>
      </Card>

      <Card>
        <Heading>More information soon</Heading>
        <Hint>A fuller policy will follow if the project goes on after the hackathon. Until then, this page is all there is.</Hint>
      </Card>
    </Screen>
  );
}
