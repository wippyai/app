/** Shared init script for availability boot and the Attention parent harness. */
export function availabilityWireTapInit() {
  const wire = window as typeof window & {
    __availabilityWireTapInstalled?: boolean
    __availabilityLatest?: unknown
  }
  if (wire.__availabilityWireTapInstalled)
    return
  wire.__availabilityWireTapInstalled = true
  const original = WebSocket.prototype.send
  WebSocket.prototype.send = function (data) {
    if (typeof data === 'string') {
      let packet
      try {
        packet = JSON.parse(data)
      }
      catch {
        // Non-JSON text must reach the original send unchanged.
      }
      if (packet?.type === 'session_command' && packet.data?.command === 'attention_availability')
        wire.__availabilityLatest = packet.data.availability
    }
    return original.call(this, data)
  }
}
