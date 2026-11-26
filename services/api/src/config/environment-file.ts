import { fileURLToPath } from 'node:url';

export const API_ENV_FILE_PATH = fileURLToPath(new URL('../../../../.env', import.meta.url));
