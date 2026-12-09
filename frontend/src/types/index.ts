export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'ATTENDANCE_OFFICER' | 'DEPARTMENT_LEADER' | 'VIEWER';
export interface User {
  id: number; name: string; email: string; role: Role; departmentId: number | null;
  mustChangePassword: boolean; permissions: string[];
}
export interface Page<T> { items: T[]; total: number; page: number; pageSize: number }
export interface Member {
  id: number; memberId: string; firstName: string; middleName: string | null; lastName: string; gender: 'MALE' | 'FEMALE';
  dateOfBirth?: string | null; phone: string | null; alternativePhone?: string | null; email: string | null;
  address?: string | null; digitalAddress?: string | null; maritalStatus?: string | null;
  membershipStatus: string; membershipCategory: string; dateJoined: string | null; baptismStatus: string;
  dateBaptized: string | null; branch: string | null; isWorker: boolean; occupation: string | null;
  departmentId: number | null; department: { id: number; name: string } | null;
  emergencyContactName?: string | null; emergencyContactPhone?: string | null; emergencyContactRelationship?: string | null;
  notes?: string | null; registrationDate: string; registeredBy: { name: string } | null; createdAt: string;
  deletedAt: string | null; photoVersion: number | null; qrActive: boolean;
}
export interface Department { id: number; name: string; description: string | null; status: 'ACTIVE' | 'DISABLED'; memberCount: number }
export type ServiceStatus = 'SCHEDULED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
export interface Service {
  id: number; name: string; type: string; description: string | null; serviceDate: string; startTime: string;
  endTime: string | null; location: string | null; status: ServiceStatus; attendanceCount: number;
}
export interface AttendanceRow {
  id: number; attendanceDate: string; checkInTime: string; method: 'QR' | 'MANUAL' | 'ADMIN'; syncedOffline: boolean;
  serviceId: number;
  member: { id: number; memberId: string; firstName: string; middleName: string | null; lastName: string };
  service: { id: number; name: string }; department: { name: string } | null; scanner: { name: string } | null;
}
export interface CheckIn {
  member: { id: number; memberId: string; name: string; department: string | null; photoVersion: number | null };
  checkInTime: string;
}
export interface QrInfo { status: 'NONE' | 'ACTIVE' | 'REVOKED'; payload: string | null; generatedAt: string | null }
export interface Settings { churchName: string; logoVersion: number | null }
