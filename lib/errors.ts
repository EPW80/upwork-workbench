export class VaultError extends Error {
  constructor(message = "The local Upwork vault could not be read.") {
    super(message);
    this.name = "VaultError";
  }
}
