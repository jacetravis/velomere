declare module "virtual:velomere-build-id" {
  export const buildIdentity: {
    fingerprint: string | null;
    revision: string | null;
  };
}
