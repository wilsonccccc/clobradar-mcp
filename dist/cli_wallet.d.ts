#!/usr/bin/env node
export declare function deriveAddressFromKeyHex(keyHex: string): string;
export declare function signEip3009TransferAuth(params: {
    signerHex: string;
    from: string;
    to: string;
    valueAtomic: bigint;
    validAfter: bigint;
    validBefore: bigint;
    nonceHex32: string;
    chainId: number;
    verifyingContract: string;
    tokenName?: string;
    tokenVersion?: string;
}): string;
export declare function forwardMcpRpcWithAutoPay(msg: Record<string, unknown>): Promise<Record<string, unknown> | null>;
export declare function runCli(argv?: string[]): Promise<void>;
