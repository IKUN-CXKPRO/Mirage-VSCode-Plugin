export interface Profile {
  id: string; name: string;
  screen: {width:number; height:number; shape:string; cornerRadius:number};
  buttons: {id:string; title:string; qcode:string}[];
}
export interface Runtime {
  pid:number; qemu:string; startedAt:string;
  endpoints?: {vnc:string; qmpAux?:string};
}
export interface Device {
  id:string; name:string; profileID:string; firmwareVersion:string;
  directory:string; profile?:Profile; runtime?:Runtime;
  state:'running'|'stopped'|'unknown';
}
export interface Settings {
  libraryPath:string; cliPath:string; executablePath:string; sourcePath:string;
  autoConnect:boolean; autoReconnect:boolean; showDeviceFrame:boolean;
  historyLines:number; maxFps:number; pauseWhenHidden:boolean;
}
