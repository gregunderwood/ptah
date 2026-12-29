export interface BoxRules {
  devBoxes: string[];
  productionBoxes: string[];
}

export function readBoxName(address: string): string;
export function describeBoxAddressRefusal(
  address: string,
  rules: BoxRules,
): string | null;
export function describeProjectBoxRefusal(
  address: string,
  projectRoot?: string,
): Promise<string | null>;
/** Gives the address back, or throws the refusal when the project's adapter does not allow the box. */
export function requireDevBox(
  address: string,
  projectRoot?: string,
): Promise<string>;
/** The same check without waiting, for a config loaded as CommonJS. */
export function requireDevBoxSync(
  address: string,
  projectRoot?: string,
): string;
export function prefixRefusal(refusal: string): string;
