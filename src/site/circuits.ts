// The website owns the layout and controls. The live module owns all
// scheduled updates. See wasm/redstone/src/lib.rs for the matching exports.
export interface Circuits {
  reset(kind:number):void
  interact(control:number):void
  step():void
  powered(kind:number):number
  lamps(kind:number):number
  lever():number
  delay(lane:number):number
}

export async function loadCircuits(url:string):Promise<Circuits> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Redstone HTTP ${response.status}`)
  const { instance } = await WebAssembly.instantiateStreaming(response, {})
  const required: (keyof Circuits)[] = ['reset','interact','step','powered','lamps','lever','delay']
  for (const name of required) {
    if (typeof instance.exports[name] !== 'function') throw new Error('Missing redstone export '+name)
  }
  return instance.exports as WebAssembly.Exports & Circuits
}

// A small illustration for source-only builds and browsers without WASM.
// The recorded replay is independent of both engines.
export function illustration():Circuits {
  const lanes = Array.from({length:4},(_,i)=>({delay:i+1,on:false,change:0,fade:0}))
  let lever=false
  let pulses:number[]=[]
  return {
    reset() {
      lever=false
      pulses=[]
      lanes.forEach((lane,i)=>Object.assign(lane,{delay:i+1,on:false,change:0,fade:0}))
    },
    interact(control) {
      if (control===0) {
        lever=!lever
        for (const lane of lanes) {
          if (!lane.change && lane.on!==lever) lane.change=lane.delay*2
        }
      } else if (control<=4) {
        const lane=lanes[control-1]
        lane.delay=lane.delay%4+1
      } else if (control>=9 && !pulses.some(age=>age<3)) pulses.push(0)
    },
    step() {
      pulses=pulses.map(age=>age+1).filter(age=>age<17)
      for (const lane of lanes) {
        if (lane.fade) lane.fade--
        if (lane.change && --lane.change===0) {
          lane.on=!lane.on || lever
          lane.fade=lane.on ? 0 : 4
          if (lane.on!==lever) lane.change=lane.delay*2
        }
      }
    },
    powered(kind) {
      if (kind===0) return lanes.reduce((mask,lane,i)=>mask | (Number(lane.on)<<i),0)
      return pulses.reduce((mask,t)=>t>0 && t<=12 ? mask | (1<<Math.floor((t-1)/2)) : mask,0)
    },
    lamps(kind) {
      if (kind===2) return Number(pulses.some(age=>age>=11))
      return lanes.reduce((mask,lane,i)=>mask | (Number(lane.on || lane.fade>0)<<i),0)
    },
    lever:()=>Number(lever),
    delay:i=>lanes[i].delay,
  }
}
