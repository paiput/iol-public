use super::*;

impl Pet {
    pub(super) fn resize_handle(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let corner = self.desktop.resize_corner();
        let palette = self.colors;
        div()
            .id("resize-panel")
            .aria_label("Arrastrá para ajustar el tamaño del panel")
            .absolute()
            .size(px(20.))
            .when(corner.left, |handle| handle.left_0())
            .when(!corner.left, |handle| handle.right_0())
            .when(corner.top, |handle| handle.top_0())
            .when(!corner.top, |handle| handle.bottom_0())
            .when(corner.top == corner.left, |handle| {
                handle.cursor_nwse_resize()
            })
            .when(corner.top != corner.left, |handle| {
                handle.cursor_nesw_resize()
            })
            .block_mouse_except_scroll()
            .on_mouse_down(MouseButton::Left, cx.listener(Self::press_resize))
            .opacity(0.55)
            .hover(|handle| handle.opacity(1.))
            .children([(6., 6.), (6., 10.), (10., 6.)].map(|(x, y)| {
                div()
                    .absolute()
                    .left(px(if corner.left { x } else { 18. - x }))
                    .top(px(if corner.top { y } else { 18. - y }))
                    .size(px(2.))
                    .rounded_full()
                    .bg(rgb(palette.secondary_on_glass))
            }))
    }
}
