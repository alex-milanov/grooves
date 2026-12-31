import { setRecordLatencyPad } from './graph';
import { setNativeCapturePad } from '../../util/pcm-capture-native';

export {
  context,
  sampleTriggered$,
  ensureNodes,
  syncRowMixer,
  syncLoopSlotMixer,
  syncMixerParams,
  applyRouting,
  getRowInput,
  getLoopSlotInput,
  getPartLoopsInput,
  syncPartLoopsMixer,
  setPartDrumsGain,
  fadePartDrumsIn,
  resume,
  whenRunning,
  play,
  cancelScheduledAfter,
  cancelAllScheduled,
  getOutputLatency,
  getRecordLatencyCompensation,
  getRecordLatencyPad,
  setRecordLatencyPad,
  rowGain,
} from './graph';

export * as samples from './samples';
export {
  listInputDevices,
  createInputStream,
  createRecorder,
  decodeBlob,
  decodeCapture,
  getNativeCaptureLatency,
} from './recording';
export { getNativeCapturePad, setNativeCapturePad } from '../../util/pcm-capture-native';

/** Apply debug pad tweaks from state into the live audio modules. */
export const syncLatencyPadsFromState = (state) => {
  setRecordLatencyPad(state?.audio?.recordLatencyPad);
  setNativeCapturePad(state?.audio?.nativeCapturePad);
};
export {
  attachInputMonitor,
  detachInputMonitor,
  setInputMonitorGain,
  getInputLevel,
} from './input-monitor';
export { scheduleBarClicks, scheduleBeatClicks, stopBarClicks } from './click';
