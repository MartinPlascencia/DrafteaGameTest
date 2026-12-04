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
    /** Animated particles: each one plays at frameRate × (1 ± this), e.g. 0.4 = 60% to 140% speed. */
    frameRateVariation?: number,
    /** Animated particles: each one plays forwards or backwards at random. */
    randomDirection?: boolean,
    /** Each particle starts at a random angle (0 to 360 degrees). */
    randomAngle?: boolean,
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