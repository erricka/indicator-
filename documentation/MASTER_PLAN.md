# MASTER DEVELOPMENT PLAN
# Multi-Tenant Staff Attendance & HR Management System

> Requirements baseline, received 1 December 2026 and kept unchanged below.
> What is built against each section, what is missing and the open decisions are in
> [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md).

**Project:** Staff Attendance Management System  
**Backend:** Laravel  
**Frontend Web:** React.js  
**Mobile Application:** React Native  
**Database:** PostgreSQL  
**Push Notifications:** Push Notification Service (provider to be determined)

**Development Objective:** Build a scalable, secure, multi-tenant attendance and basic HR management platform that allows multiple companies to manage their employees, attendance, working schedules, leave requests, missed attendance, and reporting through web and mobile applications.

---

# 1. PROJECT OVERVIEW

Develop a centralized attendance management platform with multi-tenant architecture.

Each company (tenant) will have its own database, employees, departments, organizational structure, attendance records, leave policies, and configurations.

The platform consists of:

1. Super Admin Portal
2. Company Admin Portal
3. Supervisor Portal
4. Staff Web Portal
5. Staff Mobile Application

The system must support dynamic configurations. Administrators should be able to configure working hours, shifts, timetables, public holidays, weekends, leave types, company structures, and other attendance policies without modifying application code.

## 1.1 Technology Stack

| Component | Technology |
|---|---|
| Backend API | Laravel |
| Web Frontend | React.js |
| Mobile App | React Native |
| Database | PostgreSQL |
| Authentication | JWT / SSO |
| Push Notifications | Push Notification Service |
| API Communication | REST API (proposed) |

---

# 2. SYSTEM ARCHITECTURE

## 2.1 Multi-Tenant Architecture

The platform must support multiple independent companies.

**Core requirements:**

- One centralized platform.
- One central database for platform-level information.
- Automatically create a new PostgreSQL database when a new tenant is registered.
- Each tenant database stores its own company data.
- Tenant data must be isolated from other tenants.
- Each tenant can configure its own attendance policies.
- Super Admin can manage all tenants.

### Tenant onboarding workflow

1. Super Admin logs into the central platform.
2. Super Admin creates a new tenant.
3. System registers the tenant in the central database.
4. System automatically provisions a new PostgreSQL database.
5. Run database migrations and initialize default configurations.
6. Create the first Tenant Admin account.
7. Generate tenant credentials and configuration.
8. Tenant Admin receives access to their company dashboard.

**Important:** Database provisioning must be automated, secure, and include migration and failure recovery mechanisms.

## 2.2 Authentication and SSO

Implement centralized authentication using JWT and SSO.

Requirements:

- Single Sign-On.
- Secure JWT access tokens.
- Refresh token mechanism.
- Role-based authentication.
- Tenant-aware authentication.
- Session expiration and logout.
- Password reset.
- Secure token validation between web, mobile, and backend.

A user must only access the tenant and resources they are authorized to access.

---

# 3. USER ROLES AND PERMISSIONS

Implement Role-Based Access Control (RBAC).

## 3.1 Super Admin

Full platform-level control.

Permissions:

- Create new tenants.
- View all tenants.
- Edit tenant information.
- Activate/deactivate tenants.
- Manage tenant configurations.
- Reset Tenant Admin passwords.
- Manage tenant subscriptions or status if required.
- Access platform-level monitoring.

## 3.2 Tenant Admin

Full administrative control within their own company.

Permissions:

- Manage company information.
- Manage departments and organizational structure.
- Add, edit, and manage employees.
- Manage employee accounts.
- Configure working hours.
- Configure time shifts.
- Configure timetables.
- Configure public holidays.
- Configure weekends.
- Manage leave types and entitlements.
- Approve or edit missed attendance records.
- Manage leave requests.
- View and generate reports.
- Manage staff check-in/check-out records.
- Configure attendance policies.

Tenant Admin cannot access other tenants.

## 3.3 Supervisor / Head of Department

Department-level management.

Permissions:

- View department reports (read-only).
- Monitor staff check-in/check-out.
- Edit or manage staff attendance records within authorized scope.
- Add new staff.
- Review and approve/reject missed attendance requests.
- Respond to staff requests.

Supervisor permissions must be restricted to their assigned department unless additional permissions are granted.

## 3.4 Staff

Employee-level access.

Permissions:

- View personal attendance records.
- View personal attendance reports.
- Check in and check out.
- View working schedules.
- View leave balances.
- Request leave.
- Apply for missed attendance correction.
- View request status.
- Receive approval/rejection notifications.
- Manage personal profile information.

---

# 4. COMPANY STRUCTURE MANAGEMENT

Company structure must be dynamic.

The system must not hardcode departments or organizational structures.

Tenant Admin should be able to:

- Create departments.
- Edit departments.
- Delete or deactivate departments where permitted.
- Create organizational units.
- Assign department heads.
- Assign supervisors.
- Assign employees to departments.
- Transfer employees between departments.
- Define reporting relationships.

The structure should support future expansion into multiple branches, offices, or work locations.

Employee records and historical attendance must remain intact when organizational assignments change.

---

# 5. ATTENDANCE CONFIGURATION MODULE

This module controls the company's attendance rules.

All configurations must be dynamic and manageable through the Admin Portal.

## 5.1 Public Holiday Management

The system must support government public holidays.

Requirements:

- Integrate with an official government public holiday data source.
- Import public holidays dynamically.
- Display public holidays on the company calendar.
- Allow administrators to add holidays manually.
- Allow administrators to edit or deactivate holidays.
- Support annual holiday updates.
- Identify public holidays automatically when generating attendance reports.
- Exclude public holidays from applicable working-day calculations.

The system must support different holiday calendars for different tenants if necessary.

**Important:** The government data source and synchronization method must be identified before implementation.

## 5.2 Working Hours Configuration

Administrators can configure company working hours.

Example:

| Working Period | Start | End |
|---|---|---|
| Morning | 8:00 AM | 12:00 PM |
| Break | 12:00 PM | 1:00 PM |
| Afternoon | 1:00 PM | 5:00 PM |

Requirements:

- Dynamic start and end times.
- Dynamic break periods.
- Different schedules for different departments.
- Different schedules for different employees.
- Effective dates for schedule changes.
- Support multiple working periods.
- Support future schedule configurations.

## 5.3 Time Shift Management

The system must support dynamic employee shifts.

Examples:

- Morning Shift.
- Afternoon Shift.
- Night Shift.
- Custom Shift.

Administrators can:

- Create shifts.
- Edit shifts.
- Assign shifts to employees.
- Assign shifts to departments.
- Set shift start/end times.
- Configure break times.
- Configure effective dates.
- Assign different shifts to different working days.

The system must support shifts that cross midnight.

## 5.4 Timetable Management

Provide dynamic timetable configuration.

Example:

| Timetable | Working Time |
|---|---|
| Morning | 8:00 AM – 12:00 PM |
| Afternoon | 1:00 PM – 5:00 PM |

Requirements:

- Create custom timetables.
- Assign timetables to shifts.
- Assign timetables to employees or departments.
- Configure different schedules for different days.
- Maintain historical timetable configurations.

---

# 6. LEAVE MANAGEMENT MODULE

Leave management must be dynamic.

Tenant Admin can configure leave types, entitlement amounts, rules, and yearly reset policies.

## 6.1 Default Leave Types

Initialize the system with the following default leave types:

| Leave Type | Default Annual Entitlement |
|---|---:|
| Annual Leave | 18 days |
| Sick Leave | 7 days |
| Special Leave | 90 days |
| Unpaid Leave | 30 days |

These values are initial defaults, not hardcoded limits.

Administrators must be able to:

- Create new leave types.
- Edit leave types.
- Change entitlements.
- Activate/deactivate leave types.
- Configure paid or unpaid status.
- Configure eligibility rules.
- Configure annual reset policies.

## 6.2 Leave Application Workflow

1. Staff opens the mobile application.
2. Staff selects a leave type.
3. Staff selects the leave start date and end date.
4. Staff enters the reason.
5. Staff submits the application.
6. Supervisor / Head of Department receives a notification.
7. Supervisor reviews the request.
8. Supervisor approves or rejects the request.
9. Staff receives the decision through push notification.
10. Approved leave updates the employee's leave balance and attendance records.

## 6.3 Automatic Yearly Leave Reset

The system must automatically reset or renew leave entitlements yearly.

Requirements:

- Automatic yearly processing.
- Reset based on the configured leave-year policy.
- Support employee-specific eligibility.
- Preserve historical leave records.
- Never delete previous leave applications or transactions.
- Record entitlement changes and adjustments.
- Maintain an audit trail.

**Important:** The yearly reset basis must be configurable or confirmed:
- Calendar year (January 1).
- Employee employment anniversary.
- Company-defined leave year.

The system must use a transaction-based leave balance history rather than deleting old records.

---

# 7. MISSED ATTENDANCE MANAGEMENT

Staff may occasionally forget to check in or check out.

The system must allow staff to submit missed attendance correction requests.

## 7.1 Missed Attendance Request

Staff can submit:

- Request type (missed check-in or missed check-out).
- Date of missed attendance.
- Expected attendance time.
- Reason.
- Optional photo attachment.

## 7.2 Missed Attendance Categories

The system must support dynamic missed attendance types.

Initial examples:

**A. Normal (One Site)**

Staff forgot to check in or check out at the normal work location.

**B. Forget**

Staff forgot to perform check-in/check-out and requests permission for an attendance correction.

The exact business rules for each category must be configurable.

## 7.3 Approval Workflow

1. Staff submits missed attendance request.
2. Head of Department receives notification.
3. Head of Department reviews the request.
4. Head of Department approves or rejects.
5. Approver can provide a response or explanation.
6. Staff receives a notification.
7. If approved, the attendance record is corrected.
8. System records the original attendance state and correction history.

## 7.4 Administrative Controls

Tenant Admin must be able to:

- View all missed attendance requests.
- Edit attendance records.
- Review approval history.
- Track pending requests.
- Track approved/rejected requests.
- Identify repeated missed attendance cases.

All manual attendance modifications must be recorded in an audit log.

---

# 8. STAFF CHECK-IN / CHECK-OUT MODULE

The mobile application is the primary attendance interface.

The user experience should follow the simplicity and interaction style of DingTalk attendance.

## 8.1 Mobile Check-In Interface

Provide a simple interface with:

- Check-In button.
- Check-Out button.
- Current date and time.
- Current attendance status.
- Assigned working schedule.
- Attendance history.
- Location status.

## 8.2 GPS Location Verification

When staff checks in or out:

- Request mobile GPS location.
- Capture latitude and longitude.
- Capture location accuracy.
- Record timestamp.
- Validate whether the employee is within the permitted work location.
- Store location information with the attendance record.

## 8.3 IP Address Recording

Record the public IP address associated with each attendance transaction where available.

Requirements:

- Capture server-observed client IP.
- Store IP with attendance record.
- Do not rely on client-submitted IP addresses.
- Use IP as supplementary verification, not as the sole proof of physical location.

## 8.4 NFC Attendance

Support NFC-based attendance.

Workflow:

1. Staff opens the mobile application.
2. Staff scans an authorized NFC tag.
3. Application reads the NFC identifier.
4. Backend validates the NFC tag.
5. System records attendance.
6. GPS information is collected where device permissions allow.
7. IP address is recorded.
8. Attendance result is returned to the mobile application.

NFC requirements:

- Register authorized NFC tags.
- Assign NFC tags to locations.
- Activate/deactivate tags.
- Validate tag ownership.
- Prevent duplicate attendance transactions.
- Record scan time and location.

NFC should be an additional attendance method alongside mobile check-in.

**Security consideration:** NFC identifiers should not be treated as sufficient proof of identity on their own. Implement server-side validation and anti-replay protections.

---

# 9. REPORTING MODULE

The reporting module must provide accurate attendance calculations.

Reports must respect each company's configured working hours, shifts, holidays, weekends, and leave policies.

## 9.1 Reporting Requirements

Tenant Admin:

- Company-wide attendance report.
- Department attendance report.
- Employee attendance report.
- Late arrival report.
- Early departure report.
- Absence report.
- Leave report.
- Missed attendance report.
- Check-in/check-out history.

Supervisor:

- Department reports (read-only).
- Department employee attendance.
- Staff attendance status.

Staff:

- Personal attendance report.
- Personal leave history.
- Personal check-in/check-out history.

## 9.2 Attendance Calculation Rules

The system must:

- Exclude public holidays from applicable working-day calculations.
- Exclude configured weekends from applicable working-day calculations.
- Calculate working days based on employee schedules.
- Calculate late arrivals.
- Calculate early departures.
- Calculate missing check-ins/check-outs.
- Calculate approved leave.
- Distinguish approved leave from unauthorized absence.
- Handle partial-day leave.
- Handle multiple shifts.
- Handle overnight shifts.
- Avoid counting non-working periods as attendance violations.

## 9.3 Report Filters

Provide filters for:

- Date range.
- Employee.
- Department.
- Branch/location.
- Attendance status.
- Leave type.
- Shift.

## 9.4 Report Export

Proposed export formats:

- Excel.
- CSV.
- PDF.

Report calculations must be consistent across the web interface and exported files.

---

# 10. PUSH NOTIFICATION SYSTEM

Integrate a push notification service for web and mobile applications.

Notification events include:

| Event | Recipient |
|---|---|
| Leave request submitted | Supervisor / Head of Department |
| Leave approved | Staff |
| Leave rejected | Staff |
| Missed attendance submitted | Supervisor / Head of Department |
| Missed attendance approved | Staff |
| Missed attendance rejected | Staff |
| Check-in reminder | Staff |
| Check-out reminder | Staff |
| Admin announcement | Relevant company employees |

Requirements:

- Store notification history.
- Track read/unread status.
- Support device registration.
- Support multiple devices.
- Ensure tenant isolation.
- Handle failed notification delivery.
- Avoid duplicate notifications.

---

# 11. DATABASE DESIGN

Use PostgreSQL.

The system must support a centralized platform database and separate tenant databases.

## 11.1 Central Database

Suggested entities:

- tenants
- tenant_database_connections
- platform_users
- authentication_clients
- roles
- permissions
- tenant_provisioning_logs
- platform_audit_logs

The central database stores platform-level information and tenant connection metadata.

## 11.2 Tenant Database

Suggested entities:

**Company and organization**
- company_settings
- departments
- organizational_units
- branches
- employees
- employee_profiles
- employee_employment_history

**Attendance configuration**
- public_holidays
- working_days
- working_hours
- break_periods
- shifts
- shift_assignments
- timetables
- work_locations
- nfc_tags

**Attendance**
- attendance_records
- attendance_events
- attendance_corrections
- missed_attendance_requests
- missed_attendance_approvals

**Leave management**
- leave_types
- leave_policies
- employee_leave_balances
- leave_balance_transactions
- leave_requests
- leave_approvals

**Security and permissions**
- users
- roles
- permissions
- role_permissions
- user_roles

**Notifications and auditing**
- notifications
- user_devices
- notification_logs
- audit_logs

The above is an initial logical schema. Claude must review relationships, indexes, constraints, and normalization before implementation.

## 11.3 Data Retention

Historical data must not be deleted during normal business operations.

Important records include:

- Attendance history.
- Leave history.
- Leave balance transactions.
- Approval history.
- Employee employment history.
- Attendance correction history.
- Audit logs.

Use soft deletion or deactivation where appropriate.

---

# 12. APPLICATION INTERFACES

## 12.1 Web Application (React.js)

### Super Admin Dashboard
- Tenant management.
- Tenant creation.
- Tenant database provisioning status.
- Tenant administration.
- Platform monitoring.

### Tenant Admin Dashboard
- Company overview.
- Employee management.
- Department management.
- Attendance management.
- Leave management.
- Shift and timetable configuration.
- Public holiday configuration.
- Reports.
- System settings.

### Supervisor Dashboard
- Department attendance overview.
- Staff check-in/check-out monitoring.
- Missed attendance approvals.
- Leave approvals.
- Department employee management.
- Department reports.

### Staff Web Portal
- Personal dashboard.
- Attendance history.
- Leave application.
- Leave balances.
- Personal reports.
- Request history.

## 12.2 Mobile Application (React Native)

The mobile application should prioritize staff attendance operations.

Main screens:

1. Login / SSO.
2. Home Dashboard.
3. Check-In / Check-Out.
4. GPS Location Verification.
5. NFC Attendance.
6. Working Schedule.
7. Attendance History.
8. Leave Balance.
9. Apply Leave.
10. Missed Attendance Request.
11. Request Status.
12. Notifications.
13. Profile and Settings.

---

# 13. SECURITY REQUIREMENTS

Security is a core requirement.

Implement:

- Secure JWT authentication.
- Refresh token rotation.
- Role-based access control.
- Tenant-level database isolation.
- API authorization middleware.
- Secure password hashing.
- Input validation.
- File upload validation.
- Rate limiting.
- Audit logging.
- Secure database connections.
- Protection against SQL injection.
- Protection against cross-tenant access.
- Secure storage of device tokens.
- Attendance transaction validation.
- HTTPS for all production communication.

The backend must independently validate permissions and tenant context. Never trust role, tenant, GPS, IP, or attendance values supplied by the client without server-side validation.

---

# 14. DEVELOPMENT PHASES

Claude must build this project incrementally.

Do not attempt to implement all modules in one step.

## Phase 1 — Foundation and Architecture

- Establish Laravel backend.
- Establish React.js frontend.
- Establish React Native mobile application.
- Configure PostgreSQL.
- Design central database.
- Design tenant database architecture.
- Implement authentication.
- Implement JWT and SSO.
- Implement RBAC.
- Implement automated tenant database provisioning.

**Deliverable:** Working multi-tenant foundation.

## Phase 2 — Company and Employee Management

- Tenant Admin dashboard.
- Employee management.
- Department management.
- Company structure.
- Employee assignment.
- User and role management.

**Deliverable:** Companies can manage their employees and organizational structure.

## Phase 3 — Attendance Configuration

- Public holiday management.
- Working hours.
- Weekend configuration.
- Time shifts.
- Timetables.
- Work locations.
- Effective-dated configuration.

**Deliverable:** Companies can configure their attendance rules dynamically.

## Phase 4 — Staff Attendance

- React Native attendance interface.
- Check-in/check-out.
- GPS verification.
- IP recording.
- NFC attendance.
- Attendance history.
- Attendance validation.

**Deliverable:** Staff can check in and check out through mobile.

## Phase 5 — Leave Management

- Dynamic leave types.
- Default leave policies.
- Leave applications.
- Leave approval workflow.
- Leave balance calculation.
- Automatic yearly reset.
- Leave transaction history.

**Deliverable:** Complete leave management workflow.

## Phase 6 — Missed Attendance

- Missed attendance application.
- Dynamic missed attendance types.
- Optional photo uploads.
- Supervisor approval/rejection.
- Admin correction.
- Attendance audit history.

**Deliverable:** Complete missed attendance management.

## Phase 7 — Reporting

- Attendance reports.
- Department reports.
- Employee reports.
- Leave reports.
- Public holiday and weekend calculations.
- Export to Excel, CSV, and PDF.

**Deliverable:** Accurate attendance reporting system.

## Phase 8 — Notifications

- Push notification integration.
- Approval notifications.
- Check-in reminders.
- Check-out reminders.
- Notification history.

**Deliverable:** Complete notification workflow.

## Phase 9 — Testing and Production

- Unit testing.
- API integration testing.
- Frontend testing.
- Mobile testing.
- Multi-tenant isolation testing.
- Security testing.
- Performance testing.
- Database backup and recovery.
- Production deployment.

**Deliverable:** Production-ready attendance management platform.

---

# 15. TESTING AND ACCEPTANCE CRITERIA

Claude must provide automated tests for the following scenarios.

### Multi-Tenant
- Creating a tenant automatically provisions a database.
- Tenant A cannot access Tenant B's records.
- Tenant database provisioning failures are recoverable.
- Tenant authentication resolves the correct database.

### Attendance
- Staff can check in and check out.
- Duplicate check-in is prevented.
- GPS information is recorded.
- IP address is recorded.
- NFC tags are validated.
- Attendance respects assigned shifts.
- Overnight shifts calculate correctly.

### Leave
- Leave balances are calculated correctly.
- Approved leave updates balances.
- Rejected leave does not deduct balances.
- Yearly reset preserves historical transactions.
- Ineligible employees cannot submit invalid leave requests.

### Missed Attendance
- Staff can submit correction requests.
- Supervisor can approve/reject requests.
- Staff receives the decision.
- Approved corrections update attendance records.
- Every correction is auditable.

### Reporting
- Public holidays are excluded appropriately.
- Weekends follow company configuration.
- Leave and absence are distinguished.
- Report totals match underlying attendance records.

### Permissions
- Super Admin can manage tenants.
- Tenant Admin is restricted to their own tenant.
- Supervisor is restricted to authorized departments.
- Staff can access only their own personal records.

---

# 16. IMPORTANT DEVELOPMENT RULES FOR CLAUDE

Follow these rules throughout development.

1. Build a production-oriented system, not a demo.
2. Use clean architecture and maintainable code.
3. Separate backend business logic from frontend presentation.
4. Use reusable React components.
5. Use reusable React Native components.
6. Implement database migrations and seeders.
7. Do not hardcode working hours, holidays, leave types, shifts, departments, or attendance rules.
8. All configurable business rules must be managed through the Admin Portal.
9. Preserve historical records.
10. Use database transactions for critical attendance and leave operations.
11. Implement proper API validation and error handling.
12. Implement audit logging for administrative actions.
13. Provide API documentation.
14. Write automated tests for each module.
15. Maintain a clear project README.
16. Maintain a development progress document.
17. Document environment variables and deployment procedures.
18. Do not proceed to the next development phase until the current phase passes its acceptance tests.
19. Do not silently invent missing business rules. Document assumptions and request clarification where necessary.
20. Keep all three applications compatible with the same backend API.

---

# 17. INITIAL QUESTIONS TO RESOLVE BEFORE FULL IMPLEMENTATION

Claude must identify and document these decisions before finalizing the architecture:

1. **Tenant database provisioning:** Should every company have a completely separate PostgreSQL database, including separate database credentials?
2. **SSO:** Is the intended authentication JWT-based SSO, or should an external identity provider be used?
3. **Leave reset:** Should leave balances reset on January 1, the employee's employment anniversary, or a company-defined date?
4. **Special leave:** Is the 90-day entitlement an annual entitlement, a maximum per application, or another policy?
5. **Unpaid leave:** Is the 30-day limit an annual entitlement or an administrative limit?
6. **Public holidays:** Which official Cambodian government source should be used for dynamic holiday synchronization?
7. **Attendance location:** What GPS radius is permitted around a registered company location?
8. **NFC:** Will companies use physical NFC cards, NFC stickers, or NFC-enabled devices?
9. **Approval workflow:** Does leave require Supervisor approval only, or both Supervisor and Tenant Admin approval?
10. **Missed attendance:** Should all correction requests require approval before attendance records are updated?
11. **Company structure:** Should the system support multiple branches and locations under one tenant?
12. **Push notifications:** Which service should be used for React Native and web notifications?

---

# 18. FIRST TASK FOR CLAUDE CODE

Before writing application code:

1. Analyze this entire master plan.
2. Identify missing requirements and architectural risks.
3. Propose the complete system architecture.
4. Propose the multi-tenant database provisioning design.
5. Design the central database and tenant database schemas.
6. Define the API structure.
7. Define authentication and authorization.
8. Create the development folder structure.
9. Create a detailed implementation roadmap.
10. Create `MASTER_PLAN.md`, `ARCHITECTURE.md`, `DATABASE_DESIGN.md`, `API_DESIGN.md`, and `DEVELOPMENT_PROGRESS.md`.

Present the proposed architecture and unresolved business decisions for review before starting implementation.

**Final Objective:** Deliver a secure, scalable, multi-tenant Attendance & HR Management System with Laravel, React.js, React Native, and PostgreSQL. Multiple companies must be able to operate independently on one centralized platform, with configurable attendance policies, leave management, missed attendance workflows, GPS/NFC verification, notifications, and comprehensive reporting.
