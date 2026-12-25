(() => {
    const pet = document.querySelector('#golden-puppy');
    if (!pet) return;
    const desktop = matchMedia('(min-width: 993px) and (hover: hover) and (pointer: fine)');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const canvas = pet.querySelector('canvas');
    const portrait = pet.querySelector('img');
    let scene, loading, frame = 0, last = 0, clock = 0;
    let targetX = 0, targetY = 0, headX = 0, headY = 0;
    let tailPhase = 0, tailTip = 0, ear = 0, previousTilt = 0;
    let nextBlink = 2.6, nextSniff = 6, lastStroke = -10, keyboardAction = 0;
    const actions = {head: -10, paw: -10, body: -10, tail: -10, nose: -10, ear: -10};

    async function fetchFile(url) {
        const response = await fetch(url);
        if (!response.ok) throw new Error('Puppy model asset unavailable');
        return response;
    }

    function loadCore() {
        if (window.Live2DCubismCore) return Promise.resolve();
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = pet.dataset.core;
            script.onload = resolve;
            script.onerror = reject;
            document.head.append(script);
        });
    }

    async function createScene() {
        const gl = canvas.getContext('webgl', {alpha: true, premultipliedAlpha: true, depth: false});
        if (!gl) throw new Error('WebGL unavailable');
        const modelURL = new URL(pet.dataset.model, document.baseURI);
        const settings = await (await fetchFile(modelURL)).json();
        const tex = new Image();
        tex.crossOrigin = 'anonymous';
        tex.src = new URL(settings.FileReferences.Textures[0], modelURL);
        const [binary] = await Promise.all([
            fetchFile(pet.dataset.rig).then(r => r.arrayBuffer()),
            tex.decode(), loadCore()
        ]);
        const core = window.Live2DCubismCore;
        const moc = core.Moc.fromArrayBuffer(binary);
        const model = core.Model.fromMoc(moc);
        const mesh = model.drawables;
        const parameters = model.parameters;

        function shader(type, source) {
            const result = gl.createShader(type);
            gl.shaderSource(result, source);
            gl.compileShader(result);
            if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) throw new Error('Mesh shader unavailable');
            return result;
        }
        const program = gl.createProgram();
        gl.attachShader(program, shader(gl.VERTEX_SHADER,
            'attribute vec2 position, uv; uniform vec2 scale; varying vec2 at; void main(){at=uv;gl_Position=vec4(position*scale,0.,1.);}'));
        gl.attachShader(program, shader(gl.FRAGMENT_SHADER,
            'precision mediump float; varying vec2 at; uniform sampler2D atlas; void main(){gl_FragColor=texture2D(atlas,at);}'));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Mesh shader link failed');
        gl.useProgram(program);
        const info = model.canvasinfo;
        gl.uniform2f(gl.getUniformLocation(program, 'scale'), 2 * info.PixelsPerUnit / info.CanvasWidth,
            2 * info.PixelsPerUnit / info.CanvasHeight);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        const pos = gl.getAttribLocation(program, 'position'), uv = gl.getAttribLocation(program, 'uv');
        gl.enableVertexAttribArray(pos);
        gl.enableVertexAttribArray(uv);
        function buffer(target, data, usage) {
            const result = gl.createBuffer();
            gl.bindBuffer(target, result);
            gl.bufferData(target, data, usage);
            return result;
        }
        const buffers = mesh.ids.map((_, i) => ({
            position: buffer(gl.ARRAY_BUFFER, mesh.vertexPositions[i], gl.DYNAMIC_DRAW),
            uv: buffer(gl.ARRAY_BUFFER, mesh.vertexUvs[i], gl.STATIC_DRAW),
            indices: buffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indices[i], gl.STATIC_DRAW)
        }));
        function resize() {
            const density = Math.min(devicePixelRatio, 2);
            canvas.width = Math.max(1, Math.round(pet.clientWidth * density));
            canvas.height = Math.max(1, Math.round(pet.clientHeight * density));
            gl.viewport(0, 0, canvas.width, canvas.height);
        }
        function draw(pose) {
            parameters.ids.forEach((id, i) => {
                parameters.values[i] = Math.max(parameters.minimumValues[i], Math.min(parameters.maximumValues[i], pose[id]));
            });
            model.update();
            gl.clear(gl.COLOR_BUFFER_BIT);
            buffers.forEach((part, i) => {
                gl.bindBuffer(gl.ARRAY_BUFFER, part.position);
                gl.bufferSubData(gl.ARRAY_BUFFER, 0, mesh.vertexPositions[i]);
                gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
                gl.bindBuffer(gl.ARRAY_BUFFER, part.uv);
                gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 0, 0);
                gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, part.indices);
                gl.drawElements(gl.TRIANGLES, mesh.indices[i].length, gl.UNSIGNED_SHORT, 0);
            });
        }
        return {moc, resize, draw};
    }

    function pulse(start, duration, attack = .22, release = .4) {
        const phase = (clock - start) / duration;
        if (phase < 0 || phase > 1) return 0;
        const amount = Math.min(1, phase / attack, (1 - phase) / release);
        return amount * amount * (3 - 2 * amount);
    }

    function animate(now) {
        frame = requestAnimationFrame(animate);
        if (now - last < 1000 / 30) return;
        const dt = Math.min((now - last) / 1000, .08);
        clock += dt;
        last = now;
        if (clock > nextBlink + .24) nextBlink = clock + 2.2 + Math.random() * 3.8;
        if (clock > nextSniff + 2) nextSniff = clock + 6 + Math.random() * 8;
        const cuddle = Math.max(pulse(actions.head, 1.65), pulse(lastStroke, .9));
        const paw = pulse(actions.paw, 1.5, .25, .27);
        const bow = pulse(actions.body, 1.65, .27, .35);
        const shake = pulse(actions.ear, 1.05);
        const sniff = Math.max(pulse(actions.nose, 1.2), .56 * pulse(nextSniff, 1.5));
        const excited = Math.max(cuddle, paw, bow, shake, sniff, pulse(actions.tail, 2.8));
        const follow = 1 - Math.exp(-7 * dt);
        headX += (targetX - headX) * follow;
        headY += (targetY - headY) * follow;
        const tilt = .36 * headX + .09 * Math.sin(clock * 1.4) - .75 * cuddle + .46 * paw
            + .72 * shake * Math.sin(16 * (clock - actions.ear));
        tailPhase += dt * (3.6 + excited * 10);
        const wag = (.3 + .7 * excited) * Math.sin(tailPhase);
        // A short delay lets the plume and soft ears settle after their parent joints.
        tailTip += (wag - tailTip) * (1 - Math.exp(-10 * dt));
        ear += ((previousTilt - tilt) * 3 + .18 * Math.sin(2.4 * clock) - ear) * follow;
        previousTilt = tilt;
        scene.draw({
            ParamBreath: Math.sin(clock * 2.5),
            ParamPlayBow: bow * (.88 + .12 * Math.sin((clock - actions.body) * 11)),
            ParamHeadTilt: tilt,
            ParamNod: headY * .55 + sniff * Math.sin(clock * 12) + .32 * bow - .42 * paw,
            ParamTurn: headX + .32 * sniff - .23 * bow,
            ParamTailWag: wag,
            ParamTailTip: tailTip,
            ParamEarFlop: ear + .62 * shake * Math.cos(16 * (clock - actions.ear)) + .7 * bow,
            ParamBlink: Math.max(pulse(nextBlink, .22, .38, .48), cuddle, pulse(actions.nose + .1, .25)),
            ParamTongue: .22 * Math.sin(clock * 4.5) + excited * .75 * Math.sin(clock * 9),
            ParamPawLift: paw * (.91 + .09 * Math.cos(14 * (clock - actions.paw)))
        });
    }

    function display() {
        pet.hidden = !desktop.matches;
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        if (pet.hidden) return;
        if (!portrait.hasAttribute('src')) portrait.src = pet.dataset.preview;
        const active = !document.hidden && !reducedMotion.matches;
        pet.disabled = reducedMotion.matches;
        portrait.hidden = Boolean(active && scene);
        canvas.hidden = !portrait.hidden;
        if (!active) return;
        if (scene) {
            scene.resize();
            last = performance.now();
            frame = requestAnimationFrame(animate);
        } else if (!loading) {
            loading = createScene().then(result => { scene = result; display(); }).catch(() => { pet.disabled = true; });
        }
    }
    canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        cancelAnimationFrame(frame);
        frame = 0;
        scene = null;
        portrait.hidden = false;
        canvas.hidden = true;
    });
    canvas.addEventListener('webglcontextrestored', () => { loading = null; display(); });
    function region(e) {
        const rect = pet.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width * 536;
        const y = (e.clientY - rect.top) / rect.height * 430;
        if (x < 159 && y < 264) return 'tail';
        if (x > 282 && y > 257) return 'paw';
        if (x > 305 && y < 190) {
            if (x < 365 || x > 475) return 'ear';
            if (x > 398 && y > 101) return 'nose';
            return 'head';
        }
        return 'body';
    }

    const cycle = ['head', 'paw', 'body', 'tail', 'nose', 'ear'];
    pet.addEventListener('click', e => {
        const action = e.detail ? region(e) : cycle[keyboardAction++ % cycle.length];
        actions[action] = clock;
    });
    document.addEventListener('pointermove', e => {
        if (!frame) return;
        const rect = pet.getBoundingClientRect();
        const dx = e.clientX - rect.left - rect.width * .78;
        const dy = e.clientY - rect.top - rect.height * .26;
        const attention = Math.max(0, 1 - Math.hypot(dx, dy) / 410);
        targetX = Math.tanh(dx / 72) * attention;
        targetY = Math.tanh(dy / 75) * attention;
        if (pet.contains(e.target) && region(e) === 'head' && Math.abs(e.movementX) > 2) {
            lastStroke = clock;
        }
    }, {passive: true});
    document.addEventListener('pointerleave', () => { targetX = targetY = 0; });
    desktop.addEventListener('change', display);
    reducedMotion.addEventListener('change', display);
    document.addEventListener('visibilitychange', display);
    window.addEventListener('resize', () => { if (scene && !pet.hidden) scene.resize(); });
    if ('requestIdleCallback' in window) requestIdleCallback(display, {timeout: 1800});
    else setTimeout(display, 300);
})();
