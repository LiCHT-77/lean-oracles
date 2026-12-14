export function grant(requested: number, available: number): number {
  return requested > available ? available : requested
}
