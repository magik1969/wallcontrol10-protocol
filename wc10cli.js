const tcpDefaults = {
	port: 23
}
const optionsDefaults = {
    disconnect: true,
	encoding: 'ASCII',
    duration: 1500,
    splitter: {
		timeout: 1200,
	}
}

function encode(cmd){
    let cmdObj = {
		command: cmd,
	}
    let str = cmd + ' -echo\n';
    cmdObj['encodedStr'] = str;
    cmdObj['encoded'] = Buffer.from(str, optionsDefaults.encoding);
    let found = commands.find(el => {
        let patt = el.pattern? el.pattern: /undefined/
		return patt.test(cmd) 
    })
    let dur;
    if(found)
        dur = found.duration;
    cmdObj['duration'] = dur? dur: optionsDefaults.duration;
    return cmdObj;
}

function decode(data){
    let response = {}
    response['raw'] = data;
    let str = data.toString(optionsDefaults.encoding)
    response['rawStr'] = str;
    let result = / =wcmd (?<cmd>[^\r\n]+)\r\nExitCode:(?<exitCode>\d+)\r\n(?<lines>[\s\S]+)?/.exec(str)
    if(!result){
        response['status'] = 'Err';
        response['more'] = "can't decode response";
        return response;
    }
    let cmdLine = result.groups['cmd'];
    let dataLines = result.groups['lines'];
    let exitCode = Number(result.groups['exitCode']);
    let extra = {};
    extra['exitCode'] = exitCode;
    extra['exitMsg'] = exitcodes.get(exitCode);
    response['extra'] = extra;
    response['value'] = dataLines? dataLines.trim(): '';
    if(exitCode != 0){
        response['status'] = 'Err';
        response['more'] = `${exitCode}: ${exitcodes.get(exitCode)}`;
        return response;
    }
    else response['status'] = 'OK';
    
    let params = [];
    //find -wall option
    let wallresult = /-(?:wall|wn)="?(?<wall>[\w ]+)"?/i.exec(cmdLine);
    if(wallresult){
        extra['wall'] = wallresult.groups['wall'].trim();
        params.push({name: 'wall', value: wallresult.groups['wall'].trim()})
    }
    //find -machine option
    let machineresult = /-(?:machine)="?(?<machine>[\w.:]+)"?/i.exec(cmdLine);
    if(machineresult){
        extra['machine'] = machineresult.groups['machine'];
        params.push({name: 'machine', value: machineresult.groups['machine']});
    }
    if(params.length > 0)
        response['params'] = params; //helper property. You won't probably need it

    //look for command which need to be identified and decoded
    let cmd = commands.find(el => {
        let patt = el.pattern? el.pattern: /undefined/
		return patt.test(cmdLine) 
    })
    if(!cmd)
        return response;

    response['req'] = cmd.name;
    if(cmd.value)
        response['value'] = cmd.value(dataLines);

    if(cmd.select){
        let options = [];
        response.value.forEach(el => {
            let option = {
                text: cmd.select.text(el),
                value: cmd.select.value(el)
            }
            options.push(option);
        })
        response['selValue'] = options;
    }
 
    return response;
}

function decodeLines0(str){
    return str.trim().split('\r\n');
}

function decodeLines1(str){
    let lines = str.split('\r\n');
    lines = lines.filter( el => el != '');
    let objs = [];
    lines.forEach(line => {
        let entries = line.split(',');
        let obj = {};
        entries.forEach(en => {
            let re = /(?<name>\w+)='(?<value>[^']+)'/.exec(en);
            obj[re.groups.name] = re.groups.value;
        })
        objs.push(obj);
    })
    return objs;
}

function decodeLines2(str){
    let lines = str.split('\r\n\r\n');
    lines = lines.map(el => el.trim());
    lines = lines.filter( el => el != '');
    let objs = [];
    lines.forEach(group => {
        let entries = group.split('\r\n');
        let obj = {};
        entries.forEach(en => {
            let re = /(?<name>[\w ]+):(?<value>.+)/.exec(en);
            obj[re.groups.name.trim()] = re.groups.value.trim();
            console.log();
        });
        objs.push(obj);
    })
    return objs;
}

function selectProp(objArr, def){ 
    let reduced = []
    objArr.forEach(obj =>{
        let options = {};
        Object.entries(def).forEach(entry =>{
            options[entry[0]] = obj[entry[1]]
        })
        reduced.push(options);
    })
    return reduced;
}

const commands = [
    //wcmd [-wall=wall_name] -layouts. Get layout names for wall.
    {name: 'layouts', pattern: /-\b(?:layouts|l)\b/i, value: decodeLines0},

    //wcmd [-wall=wall_name] -layout=layout_name. Apply layout for a wall.
    //wcmd [-wall=wall_name] -layout. Get current layout name for a wall.
    {name: 'layout', pattern: /-\b(?:layout|ol)\b/i, duration: 2000}, 

    //wcmd -providers. Get list of providers installed in system.
    {name: 'providers', pattern: /-(?:providers|prs)/i, value: decodeLines0},

    //wcmd [-wall=wall_name] -inputs. Get info about sources.
    {name: 'inputs', pattern: /-\b(?:inputs|inp)\b/i, value: decodeLines1, select: {
        value: function(obj){return `-provider=${obj.Provider} -Input="${obj.Input}"`},
        text: function(obj){return obj.Alias}}
    },

    //wcmd [-wall=wall_name] -openwindows. Get list of opened windows with their properties.
    {name: 'openwindows', pattern: /-(?:openwindows|ow)/i, value: decodeLines2, select: {
        text: function(obj){return `${obj.Window}: ${obj['Source Alias']}`},
        value: function(obj){return obj.Window}}},

    //wcmd -wallstate[=wall_name]. Get info about of all/specific wall.
    {name: 'wallstate', pattern: /-wallstate/i, value: decodeLines2, select: {text: function(obj){return obj['Wall Name']}, value: function(obj){return obj['Wall Name']}}},

    //wcmd -favourites
    {name: 'favourites', pattern: /-(?:favourities|favs)/i, value: decodeLines0}
]

const exitcodes = new Map([
    [0,'Success'],
    [1,'UnknownError'],
    [2,'UnknownCommandSwitch'],
    [3,'InvalidCommandValue'],
    [4,'InvalidCommand'],
    [5,'AccessDenied'],
    [6,'InvalidMachineAddress'],
    [7,'InvalidAuthenticationCredentials'],
    [8,'NoCommands'],
    [9,'RemoteCommandProxyNotSupplied'],
    [16,'CommandProviderNotSpecified'],
    [17,'WindowidRequired'],
    [18,'ConnectionDetailsNotSupplied'],
    [19,'AuthenticationFailed'],
    [20,'WindowDoesNotExist'],
    [21,'UnKnownHost'],
    [22,'InvalidPortNumber'],
    [23,'UnableToConnectToServer'],
    [24,'FileNotFound'],
    [25,'SourceFailedToOpen'],
    [32,'CommandFailed'],
    [33,'SourceIsCurrentlyOpen'],
    [34,'UnsupportedRequestForProvider'],
    [35,'CannotDeleteGlobalSources'],
    [36,'PowerStateUnsupported'],
    [37,'PowerStateCommandFailed'],
    [38,'PowerStateTransitioning'],
    [39,'PowerLevelUnsupported'],
    [40,'SourceAlreadyExists'],
    [41,'AliasRequired'],
    [48,'FailedToCreateCrop'],
    [49,'LayoutDoesNotExist'],
    [50,'FailedToSaveLayout'],
    [51,'LayoutAlreadyExist'],
    [52,'WallDoesNotExist'],
    [53,'SourceDoesNotExist'],
    [54,'WindowAlreadyExist'],
    [55,'InvalidWindowCoordinates'],
    [56,'UnsupportedCommand'],
    [57,'OsdModelError'],
    [58,'ColouredBorderError'],
    [59,'InvalidRgbSource'],
    [60,'BannerNotFound'],
    [61,'BannerAlreadyExists'],
    [62,'FavouriteNotFound']
])

module.exports = {
    encode,
	decode,
	tcpDefaults,
	optionsDefaults,
}