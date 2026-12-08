import {Socket} from 'node:net';
import {connect} from './SocketTransport';
export class QmpClient {
  private buffer=''; private nextID=0;
  private pending=new Map<number,{resolve:(v:any)=>void;reject:(e:Error)=>void;timer:NodeJS.Timeout}>();
  private greeting?:()=>void; private failGreeting?:(e:Error)=>void;
  private closed=false;
  private constructor(private socket:Socket) {
    socket.setEncoding('utf8');
    socket.on('data',(data:string)=>{
      this.buffer+=data;
      if(this.buffer.length>1024*1024) return this.dispose(new Error('QMP response exceeds limit'));
      let nl:number;
      while((nl=this.buffer.indexOf('\n'))>=0) {
        const line=this.buffer.slice(0,nl);this.buffer=this.buffer.slice(nl+1);
        try {
          const m=JSON.parse(line);
          if(m.QMP) this.greeting?.();
          const p=this.pending.get(m.id);
          if(p) {clearTimeout(p.timer);this.pending.delete(m.id);m.error?p.reject(new Error(m.error.desc??'QMP error')):p.resolve(m.return);}
        } catch {this.dispose(new Error('Invalid QMP JSON'));}
      }
    });
    socket.on('error',e=>this.dispose(e));socket.on('close',()=>this.dispose());
  }
  static async open(endpoint:string) {
    const q=new QmpClient(await connect(endpoint));
    try {
      await new Promise<void>((resolve,reject)=>{
        const timer=setTimeout(()=>reject(new Error('Auxiliary QMP is occupied or unavailable; release other tool connections. / 辅助 QMP 正忙。')),2500);
        q.greeting=()=>{clearTimeout(timer);resolve();};q.failGreeting=e=>{clearTimeout(timer);reject(e);};
      });
      q.greeting=undefined;q.failGreeting=undefined;
      await q.execute('qmp_capabilities');return q;
    } catch(e) {q.dispose();throw e;}
  }
  execute(command:string,args?:Record<string,unknown>):Promise<any> {
    if(this.closed) return Promise.reject(new Error('QMP closed'));
    const id=++this.nextID;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error(`QMP ${command} timed out`));},4000);
      this.pending.set(id,{resolve,reject,timer});
      this.socket.write(JSON.stringify({execute:command,arguments:args,id})+'\r\n');
    });
  }
  dispose(error=new Error('QMP disconnected')) {
    if(this.closed) return;this.closed=true;
    this.failGreeting?.(error);this.failGreeting=undefined;
    for(const p of this.pending.values()) {clearTimeout(p.timer);p.reject(error);}this.pending.clear();this.socket.destroy();
  }
}
