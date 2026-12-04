type ParticlesData = {
    id:string,
    speed:number,
    frameId?:string,
    url?:string,
    type:string,
    numberOfParticles: number,
    numberOfFrames?: number,
    ignoreGravity?:boolean,
    isCoin?:boolean,
    frameRate?: number,
    scale:{
        portrait:{
            from:number,
            to:number
        },
        landscape:{
            from:number,
            to:number
        },
    }
    disappearSeconds:{
        min:number,
        max:number
    }
}

type UIAssetConfig = {
    portraitPosition: {x: number, y: number},
    portraitSize: {x: number, y: number},
    landscapePosition: {x: number, y: number},
    landscapeSize: {x: number, y: number},
}

export { ParticlesData, UIAssetConfig }