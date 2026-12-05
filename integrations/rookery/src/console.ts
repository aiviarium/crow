// What a module that adds pages to the console's things builds them from: the console's API client and context, its
// page frame, and the profile's features with the dialog that applies them. Such a module mounts with the
// rookery.console facet and registers its nodes `for` the console's kinds.

export { Api, type Catalogue, type FeatureUse, type HostInfo, hostFacet, type PluginInfo, type Profile } from "./api"
export { atLeast } from "./format"
export { useLoad } from "./load"
export { asRpcError, Code, describe, hostRpc } from "./rpc"
export type { FormSchema } from "./schema"
export { fromValueMap, toValueMap } from "./value"
export { copyText } from "./views/clipboard"
export {
  type Caps,
  type Ctx,
  kinds,
  Loading,
  Missing,
  Page,
  pluginsIfAny,
  Section,
  useAction,
  usePeople,
} from "./views/common"
export { featureDraft, featureForm } from "./views/features"
export { Choice } from "./views/flows"
export { ApplyDialog } from "./views/profile"
