export interface AccessPayload {
  sub: string;              // user id
  sid: string;              // login session id
  schoolId: string | null;  // null only for platform admins
  roles: string[];
}

export interface SelectPayload {
  sub: string;
  deviceId?: string;
}