/** Error carrying the JSON-RPC code and the original PixelForge code, when present. */
export class PfRpcError extends Error {
  constructor(
    message: string,
    readonly code: number,
    readonly ruCode?: string,
    readonly httpStatus?: number,
  ) {
    super(message);
    this.name = "PfRpcError";
  }
}

export class BridgeTransportError extends Error {
  constructor(message: string, readonly detail?: string, readonly lastDeliveredSequence?: number) {
    super(message);
    this.name = "BridgeTransportError";
  }
}
