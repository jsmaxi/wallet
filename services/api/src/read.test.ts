import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Address, Keypair, StrKey, hash, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { BadRequest, codeOfInstance, contractRefused, isAssetInstance, readCall } from './read.ts';
import { MAX_APPROVALS, MAX_APPROVAL_CHARS, MAX_CALL_CHARS } from './rules.ts';

// Made-up values in the right shapes. None of them exists on any network.
// Under Node the SDK works with Node's own byte type, so the test values are of that type there.
const raw = (data: Uint8Array): Uint8Array => (typeof Buffer === 'undefined' ? data : Buffer.from(data));
const bytes = (length: number, fill: number): Uint8Array => raw(new Uint8Array(length).fill(fill));
const contract = (fill: number): string => StrKey.encodeContract(bytes(32, fill) as never);
const account = (fill: number): string => Keypair.fromRawEd25519Seed(bytes(32, fill) as never).publicKey();

const WALLET = contract(1);
const OTHER_WALLET = contract(2);
const TOKEN = contract(3);
const POOL = contract(4);
const POLICY = contract(5);
const VERIFIER = contract(6);
const PERSON = account(7);
const DEPLOYER = account(8);
const CODE_HASH = bytes(32, 0xab);

const address = (text: string) => Address.fromString(text).toScVal();
const amount = (units: bigint) => nativeToScVal(units, { type: 'i128' });
const u32 = (value: number) => xdr.ScVal.scvU32(value);

function invokeArgs(target: string, name: string, args: xdr.ScVal[]): xdr.InvokeContractArgs {
  return new xdr.InvokeContractArgs({ contractAddress: Address.fromString(target).toScAddress(), functionName: name, args });
}
const invoke = (target: string, name: string, args: xdr.ScVal[]): xdr.HostFunction =>
  xdr.HostFunction.hostFunctionTypeInvokeContract(invokeArgs(target, name, args));

function approvalBy(who: string): xdr.SorobanCredentials {
  return xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({
    address: Address.fromString(who).toScAddress(),
    nonce: 7n as never,
    signatureExpirationLedger: 100,
    signature: xdr.ScVal.scvVoid(),
  }));
}

function entry(credentials: xdr.SorobanCredentials, authorized: xdr.SorobanAuthorizedFunction, further: xdr.SorobanAuthorizedInvocation[] = []): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials,
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: authorized, subInvocations: further }),
  });
}
const forCall = (args: xdr.InvokeContractArgs) => xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(args);

const text = (value: { toXDR(format: 'base64'): string }): string => value.toXDR('base64');
const request = (func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[] = []) => ({ func: text(func), auth: auth.map(text) });

/** A transfer of 5 units out of `from`, approved by `by` for exactly that call. */
function transferRequest(from: string = WALLET, by: string = from) {
  const args = [address(from), address(PERSON), amount(5n)];
  return request(invoke(TOKEN, 'transfer', args), [entry(approvalBy(by), forCall(invokeArgs(TOKEN, 'transfer', args)))]);
}

test('a transfer out of a wallet is read with its token, its payer and its one exact approval', () => {
  const { facts, func, auth } = readCall(transferRequest());
  assert.deepEqual(facts, {
    kind: 'transfer', token: TOKEN, from: WALLET, argCount: 3,
    auth: [{ credentials: 'address', address: WALLET, coversExactlyTheCall: true, subInvocations: 0 }],
  });
  // What comes back is what was sent, so that the transaction carries the checked data and no other.
  assert.equal(text(func), transferRequest().func);
  assert.equal(auth.length, 1);
  assert.equal(text(auth[0]!), transferRequest().auth[0]);
});

test('a transfer out of a plain account names no paying wallet', () => {
  const { facts } = readCall(transferRequest(PERSON));
  assert.equal(facts.kind, 'transfer');
  if (facts.kind !== 'transfer') return;
  assert.equal(facts.from, null);
  // The approval is still read as given: who approves is for the rules to judge.
  assert.equal(facts.auth[0]!.address, PERSON);
});

test('an approval is exact only when it is for the same contract, function and values', () => {
  const args = [address(WALLET), address(PERSON), amount(5n)];
  const func = invoke(TOKEN, 'transfer', args);
  const exact = (authorized: xdr.InvokeContractArgs): boolean => {
    const { facts } = readCall(request(func, [entry(approvalBy(WALLET), forCall(authorized))]));
    return facts.kind === 'transfer' && facts.auth[0]!.coversExactlyTheCall;
  };
  assert.equal(exact(invokeArgs(TOKEN, 'transfer', args)), true);
  assert.equal(exact(invokeArgs(TOKEN, 'transfer', [address(WALLET), address(PERSON), amount(6n)])), false, 'another amount');
  assert.equal(exact(invokeArgs(TOKEN, 'transfer', [address(WALLET), address(OTHER_WALLET), amount(5n)])), false, 'another recipient');
  assert.equal(exact(invokeArgs(POOL, 'transfer', args)), false, 'another contract');
  assert.equal(exact(invokeArgs(TOKEN, 'approve', args)), false, 'another function');
  assert.equal(exact(invokeArgs(TOKEN, 'transfer', [...args, u32(1)])), false, 'one value more');
});

test('further calls under an approval are counted', () => {
  const args = [address(WALLET), address(PERSON), amount(5n)];
  const under = new xdr.SorobanAuthorizedInvocation({ function: forCall(invokeArgs(POOL, 'anything', [])), subInvocations: [] });
  const { facts } = readCall(request(invoke(TOKEN, 'transfer', args), [entry(approvalBy(WALLET), forCall(invokeArgs(TOKEN, 'transfer', args)), [under, under])]));
  assert.equal(facts.kind, 'transfer');
  if (facts.kind !== 'transfer') return;
  assert.equal(facts.auth[0]!.subInvocations, 2);
  assert.equal(facts.auth[0]!.coversExactlyTheCall, true);
});

test('an approval by the account that sends the transaction is named as such and carries no address', () => {
  const args = [address(WALLET), address(PERSON), amount(5n)];
  const bySender = entry(xdr.SorobanCredentials.sorobanCredentialsSourceAccount(), forCall(invokeArgs(TOKEN, 'transfer', args)));
  const { facts } = readCall(request(invoke(TOKEN, 'transfer', args), [bySender]));
  assert.equal(facts.kind, 'transfer');
  if (facts.kind !== 'transfer') return;
  assert.deepEqual(facts.auth, [{ credentials: 'source-account', address: null, coversExactlyTheCall: true, subInvocations: 0 }]);
});

test('every approval of a request is read, in order', () => {
  const args = [address(WALLET), address(PERSON), amount(5n)];
  const exact = forCall(invokeArgs(TOKEN, 'transfer', args));
  const { facts } = readCall(request(invoke(TOKEN, 'transfer', args), [entry(approvalBy(OTHER_WALLET), exact), entry(approvalBy(WALLET), exact)]));
  assert.equal(facts.kind, 'transfer');
  if (facts.kind !== 'transfer') return;
  assert.deepEqual(facts.auth.map((item) => item.address), [OTHER_WALLET, WALLET]);
});

test('a claim, a permission and a swap are read with the wallet they are for', () => {
  const claim = readCall(request(invoke(TOKEN, 'claim', [address(WALLET)]))).facts;
  assert.deepEqual(claim, { kind: 'claim', token: TOKEN, to: WALLET, argCount: 1, auth: [] });

  const approveArgs = [address(WALLET), address(POOL), amount(10n), u32(500)];
  const approve = readCall(request(invoke(TOKEN, 'approve', approveArgs), [entry(approvalBy(WALLET), forCall(invokeArgs(TOKEN, 'approve', approveArgs)))])).facts;
  assert.equal(approve.kind, 'approve');
  if (approve.kind === 'approve') {
    assert.equal(approve.token, TOKEN);
    assert.equal(approve.owner, WALLET);
    assert.equal(approve.argCount, 4);
    assert.equal(approve.auth[0]!.coversExactlyTheCall, true);
  }

  const swapArgs = [address(WALLET), address(TOKEN), amount(10n), amount(9n)];
  const swap = readCall(request(invoke(POOL, 'swap', swapArgs), [entry(approvalBy(WALLET), forCall(invokeArgs(POOL, 'swap', swapArgs)))])).facts;
  assert.equal(swap.kind, 'swap');
  if (swap.kind === 'swap') {
    assert.equal(swap.pool, POOL);
    assert.equal(swap.user, WALLET);
    assert.equal(swap.argCount, 4);
  }
});

test('a first value that is not a contract address leaves the wallet unnamed', () => {
  const claimForPerson = readCall(request(invoke(TOKEN, 'claim', [address(PERSON)]))).facts;
  assert.ok(claimForPerson.kind === 'claim' && claimForPerson.to === null);
  const claimForNumber = readCall(request(invoke(TOKEN, 'claim', [u32(1)]))).facts;
  assert.ok(claimForNumber.kind === 'claim' && claimForNumber.to === null);
  const claimWithNothing = readCall(request(invoke(TOKEN, 'claim', []))).facts;
  assert.ok(claimWithNothing.kind === 'claim' && claimWithNothing.to === null && claimWithNothing.argCount === 0);
  const swapByPerson = readCall(request(invoke(POOL, 'swap', [address(PERSON), address(TOKEN), amount(1n), amount(1n)]))).facts;
  assert.ok(swapByPerson.kind === 'swap' && swapByPerson.user === null);
});

test('adding a rule is read with the policies it attaches', () => {
  const policies = (keys: xdr.ScVal[]) => xdr.ScVal.scvMap(keys.map((key) => new xdr.ScMapEntry({ key, val: xdr.ScVal.scvVoid() })));
  const rule = (last: xdr.ScVal) => [xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Default')]), xdr.ScVal.scvString('a rule'), xdr.ScVal.scvVoid(), xdr.ScVal.scvVec([]), last];
  const read = (args: xdr.ScVal[]) => readCall(request(invoke(WALLET, 'add_context_rule', args))).facts;

  const none = read(rule(policies([])));
  assert.deepEqual(none, { kind: 'wallet-rule', wallet: WALLET, functionName: 'add_context_rule', argCount: 5, policies: [], auth: [] });
  const one = read(rule(policies([address(POLICY)])));
  assert.ok(one.kind === 'wallet-rule');
  if (one.kind === 'wallet-rule') assert.deepEqual(one.policies, [POLICY]);

  // Policies that cannot be read are reported as unreadable, never as none.
  const notAMap = read(rule(xdr.ScVal.scvVec([])));
  assert.ok(notAMap.kind === 'wallet-rule' && notAMap.policies === null);
  const keyedByNumber = read(rule(policies([u32(1)])));
  assert.ok(keyedByNumber.kind === 'wallet-rule' && keyedByNumber.policies === null);
  const keyedByPerson = read(rule(policies([address(POLICY), address(PERSON)])));
  assert.ok(keyedByPerson.kind === 'wallet-rule' && keyedByPerson.policies === null);
  const tooShort = read(rule(policies([])).slice(0, 4));
  assert.ok(tooShort.kind === 'wallet-rule' && tooShort.policies === null && tooShort.argCount === 4);
});

test('removing a rule is read as a rule change without policies', () => {
  const args = [u32(3)];
  const { facts } = readCall(request(invoke(WALLET, 'remove_context_rule', args), [entry(approvalBy(WALLET), forCall(invokeArgs(WALLET, 'remove_context_rule', args)))]));
  assert.deepEqual(facts, {
    kind: 'wallet-rule', wallet: WALLET, functionName: 'remove_context_rule', argCount: 1, policies: [],
    auth: [{ credentials: 'address', address: WALLET, coversExactlyTheCall: true, subInvocations: 0 }],
  });
});

test('any other function is reported by name, and its values are not looked at', () => {
  for (const name of ['burn', 'add_signer', 'transfer_from', 'Transfer', 'transfer ', 'mint', 'set_admin', 'upgrade']) {
    const { facts } = readCall(request(invoke(TOKEN, name, [address(WALLET)])));
    assert.deepEqual(facts, { kind: 'other-call', contract: TOKEN, functionName: name }, name);
  }
});

// A new wallet as the app makes it: one passkey signer, no policies, the address derived from the passkey.
function creation(changes: { keyData?: Uint8Array; salt?: Uint8Array; args?: xdr.ScVal[]; from?: string; executable?: xdr.ContractExecutable } = {}) {
  const passkeyId = bytes(16, 0x55);
  const keyData = raw(changes.keyData ?? new Uint8Array([0x04, ...bytes(64, 0x11), ...passkeyId]));
  const signer = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('External'), address(VERIFIER), xdr.ScVal.scvBytes(keyData as never)]);
  const args = changes.args ?? [xdr.ScVal.scvVec([signer]), xdr.ScVal.scvMap([])];
  return new xdr.CreateContractArgsV2({
    contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({
      address: Address.fromString(changes.from ?? DEPLOYER).toScAddress(),
      salt: raw(changes.salt ?? new Uint8Array(hash(passkeyId as never))) as never,
    })),
    executable: changes.executable ?? xdr.ContractExecutable.contractExecutableWasm(CODE_HASH as never),
    constructorArgs: args,
  });
}
const creationRequest = (create: xdr.CreateContractArgsV2, approved: xdr.CreateContractArgsV2 = create, by: string = DEPLOYER) =>
  request(xdr.HostFunction.hostFunctionTypeCreateContractV2(create), [
    entry(approvalBy(by), xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(approved)),
  ]);

test('a wallet created the way the app does it is read as such', () => {
  const { facts } = readCall(creationRequest(creation()));
  assert.deepEqual(facts, {
    kind: 'create-wallet',
    code: 'ab'.repeat(32),
    deployer: DEPLOYER,
    onePasskeySigner: true,
    verifier: VERIFIER,
    saltMatchesPasskey: true,
    policies: 0,
    auth: [{ credentials: 'address', address: DEPLOYER, coversExactlyTheCall: true, subInvocations: 0 }],
  });
});

test('a new wallet whose address is not derived from its passkey is told apart', () => {
  const { facts } = readCall(creationRequest(creation({ salt: bytes(32, 0x99) })));
  assert.ok(facts.kind === 'create-wallet' && facts.saltMatchesPasskey === false && facts.onePasskeySigner === true);
});

test('a new wallet with a key that is not a passkey key is not a one-passkey wallet', () => {
  const noIdentifier = readCall(creationRequest(creation({ keyData: new Uint8Array([0x04, ...bytes(64, 0x11)]) }))).facts;
  assert.ok(noIdentifier.kind === 'create-wallet' && noIdentifier.onePasskeySigner === false && noIdentifier.saltMatchesPasskey === false);
  const wrongStart = readCall(creationRequest(creation({ keyData: new Uint8Array([0x02, ...bytes(64, 0x11), ...bytes(16, 0x55)]) }))).facts;
  assert.ok(wrongStart.kind === 'create-wallet' && wrongStart.onePasskeySigner === false);
  const plainKey = readCall(creationRequest(creation({ keyData: bytes(32, 0x07) }))).facts;
  assert.ok(plainKey.kind === 'create-wallet' && plainKey.onePasskeySigner === false);
});

test('a new wallet with two signers, with policies or with other start values is told apart', () => {
  const key = raw(new Uint8Array([0x04, ...bytes(64, 0x11), ...bytes(16, 0x55)]));
  const signer = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('External'), address(VERIFIER), xdr.ScVal.scvBytes(key as never)]);
  const policy = new xdr.ScMapEntry({ key: address(POLICY), val: xdr.ScVal.scvVoid() });

  const two = readCall(creationRequest(creation({ args: [xdr.ScVal.scvVec([signer, signer]), xdr.ScVal.scvMap([])] }))).facts;
  assert.ok(two.kind === 'create-wallet' && two.onePasskeySigner === false && two.verifier === null);
  const withPolicy = readCall(creationRequest(creation({ args: [xdr.ScVal.scvVec([signer]), xdr.ScVal.scvMap([policy])] }))).facts;
  assert.ok(withPolicy.kind === 'create-wallet' && withPolicy.policies === 1);
  // Start values in another shape: the policies count as present, so the rules refuse.
  const oneValue = readCall(creationRequest(creation({ args: [xdr.ScVal.scvVec([signer])] }))).facts;
  assert.ok(oneValue.kind === 'create-wallet' && oneValue.onePasskeySigner === false && oneValue.policies === 1);
  const noValues = readCall(creationRequest(creation({ args: [] }))).facts;
  assert.ok(noValues.kind === 'create-wallet' && noValues.onePasskeySigner === false && noValues.policies === 1);
  const otherKind = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Delegated'), address(VERIFIER), xdr.ScVal.scvBytes(key as never)]);
  const delegated = readCall(creationRequest(creation({ args: [xdr.ScVal.scvVec([otherKind]), xdr.ScVal.scvMap([])] }))).facts;
  assert.ok(delegated.kind === 'create-wallet' && delegated.onePasskeySigner === false);
});

test('a contract made from the network\'s built-in asset code names no wallet code', () => {
  const { facts } = readCall(creationRequest(creation({ executable: xdr.ContractExecutable.contractExecutableStellarAsset() })));
  assert.ok(facts.kind === 'create-wallet' && facts.code === null);
});

test('an approval of another creation than the one requested is not exact', () => {
  const { facts } = readCall(creationRequest(creation(), creation({ salt: bytes(32, 0x99) })));
  assert.ok(facts.kind === 'create-wallet' && facts.auth[0]!.coversExactlyTheCall === false);
  // An approval of a contract call is not an approval of a creation either.
  const asCall = request(xdr.HostFunction.hostFunctionTypeCreateContractV2(creation()), [entry(approvalBy(DEPLOYER), forCall(invokeArgs(TOKEN, 'transfer', [])))]);
  const mixed = readCall(asCall).facts;
  assert.ok(mixed.kind === 'create-wallet' && mixed.auth[0]!.coversExactlyTheCall === false);
});

test('uploading code is reported as unsupported', () => {
  const { facts } = readCall(request(xdr.HostFunction.hostFunctionTypeUploadContractWasm(bytes(8, 1) as never)));
  assert.equal(facts.kind, 'unsupported');
});

test('a body that is not a call and a list of approvals is a bad request', () => {
  const good = transferRequest();
  for (const body of [null, undefined, 7, 'text', [], {}, { func: good.func }, { auth: good.auth }, { func: 7, auth: [] }, { func: good.func, auth: 'x' }, { func: good.func, auth: [7] }]) {
    assert.throws(() => readCall(body), BadRequest, JSON.stringify(body) ?? String(body));
  }
});

test('text that is not transaction data is a bad request, and so is the wrong kind of data', () => {
  const good = transferRequest();
  assert.throws(() => readCall({ func: 'not base64 at all!', auth: [] }), BadRequest);
  assert.throws(() => readCall({ func: 'AAAA', auth: [] }), BadRequest);
  assert.throws(() => readCall({ func: good.func, auth: ['AAAA'] }), BadRequest);
  // An approval where the call belongs, and the call where an approval belongs.
  assert.throws(() => readCall({ func: good.auth[0], auth: [] }), BadRequest);
  assert.throws(() => readCall({ func: good.func, auth: [good.func] }), BadRequest);
  // Bytes after the end of the call.
  assert.throws(() => readCall({ func: good.func + 'AAAA', auth: [] }), BadRequest);
});

test('a request over the size limits is refused before anything is decoded', () => {
  const good = transferRequest();
  assert.throws(() => readCall({ func: 'A'.repeat(MAX_CALL_CHARS + 1), auth: [] }), /"func"/);
  assert.throws(() => readCall({ func: good.func, auth: ['A'.repeat(MAX_APPROVAL_CHARS + 1)] }), /"auth"/);
  assert.throws(() => readCall({ func: good.func, auth: Array.from({ length: MAX_APPROVALS + 1 }, () => good.auth[0]) }), /"auth"/);
  // As many approvals as the limit allows are read.
  const { facts } = readCall({ func: good.func, auth: Array.from({ length: MAX_APPROVALS }, () => good.auth[0]) });
  assert.ok(facts.kind === 'transfer' && facts.auth.length === MAX_APPROVALS);
});

test('what a contract instance runs: uploaded code, the built-in asset code, or nothing readable', () => {
  const uploaded = { contractData: { val: { instance: { executable: { type: 'contractExecutableWasm', wasmHash: { toBytes: () => CODE_HASH } } } } } };
  const asset = { contractData: { val: { instance: { executable: { type: 'contractExecutableStellarAsset' } } } } };
  assert.equal(codeOfInstance(uploaded), 'ab'.repeat(32));
  assert.equal(isAssetInstance(uploaded), false);
  assert.equal(codeOfInstance(asset), null);
  assert.equal(isAssetInstance(asset), true);
  for (const nothing of [null, undefined, {}, { contractData: {} }, { contractData: { val: {} } }, { contractData: { val: { instance: {} } } }, 7, 'text']) {
    assert.equal(codeOfInstance(nothing), null);
    assert.equal(isAssetInstance(nothing), false);
  }
  // Uploaded code without a hash is no code.
  assert.equal(codeOfInstance({ contractData: { val: { instance: { executable: { type: 'contractExecutableWasm' } } } } }), null);
});

test('a refusal by a listed contract with the given error number is found in the events', () => {
  const failure = (code: number) => xdr.ScVal.scvError(xdr.ScError.sceContract(code));
  const event = (by: number, topics: xdr.ScVal[]) => ({ event: { contractId: { toBytes: () => bytes(32, by) }, body: { v0: { topics } } } });

  assert.equal(contractRefused([event(5, [xdr.ScVal.scvSymbol('error'), failure(3221)])], [POLICY], 3221), true);
  assert.equal(contractRefused([event(5, [failure(3220)])], [POLICY], 3221), false, 'another error number');
  assert.equal(contractRefused([event(3, [failure(3221)])], [POLICY], 3221), false, 'another contract');
  assert.equal(contractRefused([event(5, [failure(3221)])], [], 3221), false, 'no contract listed');
  assert.equal(contractRefused([event(5, [u32(3221)])], [POLICY], 3221), false, 'a plain number is not an error');
  assert.equal(contractRefused([event(3, [failure(1)]), event(5, [failure(3221)])], [POLICY], 3221), true, 'found among others');
});

test('events that cannot be read say nothing and break nothing', () => {
  const failure = xdr.ScVal.scvError(xdr.ScError.sceContract(3221));
  const good = { event: { contractId: { toBytes: () => bytes(32, 5) }, body: { v0: { topics: [failure] } } } };
  for (const nothing of [null, undefined, 'text', 7, {}, []]) assert.equal(contractRefused(nothing, [POLICY], 3221), false);
  const broken = [
    null, 7, {}, { event: null }, { event: {} }, { event: { contractId: null } },
    { event: { contractId: { toBytes: () => bytes(5, 5) } } },
    { event: { contractId: { toBytes: () => { throw new Error('unreadable'); } } } },
    { event: { contractId: { toBytes: () => bytes(32, 5) }, body: {} } },
    { event: { contractId: { toBytes: () => bytes(32, 5) }, body: { v0: { topics: ['not a value'] } } } },
  ];
  assert.equal(contractRefused(broken, [POLICY], 3221), false);
  assert.equal(contractRefused([...broken, good], [POLICY], 3221), true, 'a readable event after unreadable ones still counts');
});
