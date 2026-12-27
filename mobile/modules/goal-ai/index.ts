import { requireOptionalNativeModule } from 'expo';
import type { NativePlanner } from '../../src/ai/plan';

/** Null when the app was built without it. src/ai then uses saved paths. */
export default requireOptionalNativeModule<NativePlanner>('GoalAi');
