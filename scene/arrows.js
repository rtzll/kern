// One contour keeps the arrowhead, bend and stem flush at grazing angles.
export function arrow(label,w,side,top) {
    const offset=label==="shift"?side*(w-1)/2:label==="back"?.407:.39;
    const tail=label==="return" ?
        [[-.02,-.152],[.204,-.152],[.204,-.112],[.02,-.112]] :
        [[-.02,-.152],[.02,-.152]];
    const outline=[...tail,[.02,.087],[.099,.008],[.127,.036],
        [0,.163],[-.127,.036],[-.099,.008],[-.02,.087]];
    return outline.map(([x,y])=>label==="shift" ? [offset+x,y,top] :
        [offset-y,x-(label==="return"?.075:0),top]);
}
