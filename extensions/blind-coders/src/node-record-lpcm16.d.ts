declare module 'node-record-lpcm16' {
  export interface RecordOptions {
    sampleRate?: number;
    channels?: number;
    audioType?: string;
    recorder?: string;
    endOnSilence?: boolean;
    threshold?: number;
    silence?: string;
    device?: string;
  }

  export interface Recording {
    stream(): NodeJS.ReadableStream;
    stop(): void;
    process?: import('child_process').ChildProcess;
  }

  export function record(options?: RecordOptions): Recording;
}
