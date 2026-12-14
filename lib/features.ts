// Public build switches only. Credentials and permissions stay on the server.
export const classroomEnabled = process.env.NEXT_PUBLIC_ENABLE_CLASSROOM === 'true'
export const claudeEnabled = process.env.NEXT_PUBLIC_ENABLE_CLAUDE === 'true'
// Sending is only offered by the official build and requires a new file selection each time.
export const scanService = 'https://zowmhlgjwaxcxhzvwibn.supabase.co/functions/v1/scan'
export function supportsScan() {
  return (
    location.origin === 'https://medfoy.vercel.app' || location.origin === 'http://127.0.0.1:3110'
  )
}
