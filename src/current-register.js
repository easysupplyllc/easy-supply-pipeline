// Shared by source health, screening and secondary notice matching.
export function currentRegister(s){
 const h=s.health
 return s.status==='updated'&&s.originVerified!==false&&s.pages===1&&s.refreshed===1&&
  h?.condition==='current'&&h.stale===false&&h.failures===0&&!h.manualHold&&!h.retryAt&&
  Number.isFinite(Date.parse(s.checked))&&h.lastSuccess===s.checked&&h.lastAttempt===s.checked
}
