import AsyncStorage from '@react-native-async-storage/async-storage';

import { config } from '@/config';

import { createHttpApi } from './httpApi';
import { createMockApi } from './mock/mockApi';
import type { AttendanceApi } from './types';

export * from './types';

/** The app's single backend: the REST API when configured, otherwise the on-device demo. */
export const api: AttendanceApi = config.demoMode
  ? createMockApi({
      storage: AsyncStorage,
      office: config.demoOffice,
      maxAccuracyMeters: config.maxAccuracyMeters,
      latencyMs: 450,
    })
  : createHttpApi(config.apiUrl);
