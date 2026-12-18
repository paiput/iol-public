export class IolRequestError extends Error {
  override name = "IolRequestError";
  readonly path: string;
  readonly status: number;

  constructor(path: string, status: number) {
    super(`IOL request to ${path} failed with status ${status}`);
    this.path = path;
    this.status = status;
  }
}

export class IolNotFoundError extends IolRequestError {
  override name = "IolNotFoundError";

  constructor(path: string) {
    super(path, 404);
  }
}
