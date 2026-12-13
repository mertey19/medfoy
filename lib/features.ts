// Public build switches only. Credentials and permissions stay on the server.
export const classroomEnabled = process.env.NEXT_PUBLIC_ENABLE_CLASSROOM === 'true'
export const claudeEnabled = process.env.NEXT_PUBLIC_ENABLE_CLAUDE === 'true'
