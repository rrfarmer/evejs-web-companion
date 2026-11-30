/** contracts/link.py: format_contract_url (u'contract:{}//{}' of the start system and the contract) and parse_contract_url. */
export const contractLinkUrl = (solarSystemID: number, contractID: number): string => `contract:${solarSystemID}//${contractID}`;

export function parseContractUrl(url: string): { readonly solarSystemID: number; readonly contractID: number } | null {
  const m = /^contract:(\d+)\/\/(\d+)$/.exec(url);
  return m ? { solarSystemID: Number(m[1]), contractID: Number(m[2]) } : null;
}
