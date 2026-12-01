// CSS imported as text (`with { type: "text" }`), which styles.ts injects.
declare module "*.css" {
  const text: string
  export default text
}
