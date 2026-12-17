import type { Role } from '../config/constants';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  farmName: string;
  isVerified: boolean;
}
